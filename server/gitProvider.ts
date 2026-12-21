export interface RemoteRepositorySummary {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  permissions: {
    admin: boolean;
    push: boolean;
    pull: boolean;
  };
  htmlUrl: string;
}

export interface RemoteBranchRecord {
  name: string;
  isProtected: boolean;
  isDefault: boolean;
  latestCommit: {
    sha: string;
    message: string;
    author: string;
    date: string;
  };
  syncStatus: 'synced' | 'ahead' | 'behind' | 'diverged' | 'unknown';
  aheadBy: number;
  behindBy: number;
}

export class GitProviderError extends Error {
  status: number;
  code:
    | 'UNAUTHENTICATED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'INVALID_BRANCH_NAME'
    | 'VALIDATION_ERROR'
    | 'PROVIDER_ERROR';

  constructor(
    status: number,
    code: GitProviderError['code'],
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface GitProviderAdapter {
  readonly providerId: 'github';
  listRepositories(token: string): Promise<RemoteRepositorySummary[]>;
  listBranches(
    token: string,
    owner: string,
    repo: string
  ): Promise<{
    defaultBranch: string;
    canPush: boolean;
    branches: RemoteBranchRecord[];
  }>;
  createBranch(
    token: string,
    owner: string,
    repo: string,
    branchName: string,
    fromBranch?: string
  ): Promise<RemoteBranchRecord>;
}

const VALID_REPO_SEGMENT = /^[a-zA-Z0-9._-]+$/;
const VALID_BRANCH_NAME = /^[a-zA-Z0-9._/-]+$/;

export function assertValidRepoIdentifiers(owner: string, repo: string): void {
  if (!VALID_REPO_SEGMENT.test(owner) || !VALID_REPO_SEGMENT.test(repo)) {
    throw new GitProviderError(400, 'VALIDATION_ERROR', 'Invalid repository owner or name.');
  }
}

export function assertValidRemoteBranchName(name: string): void {
  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed.length > 120 ||
    !VALID_BRANCH_NAME.test(trimmed) ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.endsWith('.lock') ||
    trimmed.includes('..') ||
    trimmed.includes('//') ||
    trimmed.includes('@{')
  ) {
    throw new GitProviderError(
      400,
      'INVALID_BRANCH_NAME',
      'Invalid Git branch name. Use letters, digits, /, ., _, or - without ".." or trailing ".lock".'
    );
  }
}

async function githubRequest<T>(
  token: string,
  apiPath: string,
  init?: RequestInit
): Promise<T> {
  const resp = await fetch(`https://api.github.com${apiPath}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'Terraform-Visual-Studio',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init?.headers ?? {}),
    },
  });

  if (resp.status === 401) {
    throw new GitProviderError(
      401,
      'UNAUTHENTICATED',
      'GitHub session expired or was revoked. Reconnect your GitHub account.'
    );
  }
  if (resp.status === 403) {
    const body = (await resp.json().catch(() => ({}))) as { message?: string };
    throw new GitProviderError(
      403,
      'FORBIDDEN',
      body.message || 'Insufficient GitHub repository permissions for this operation.'
    );
  }
  if (resp.status === 404) {
    throw new GitProviderError(
      404,
      'NOT_FOUND',
      'Repository or branch was not found, or your token lacks access to it.'
    );
  }
  if (resp.status === 422) {
    const body = (await resp.json().catch(() => ({}))) as { message?: string };
    throw new GitProviderError(
      422,
      'VALIDATION_ERROR',
      body.message || 'GitHub rejected the branch operation (already exists or protected).'
    );
  }
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { message?: string };
    throw new GitProviderError(
      502,
      'PROVIDER_ERROR',
      body.message || `GitHub API returned HTTP ${resp.status}.`
    );
  }
  return (await resp.json()) as T;
}

export const githubProviderAdapter: GitProviderAdapter = {
  providerId: 'github',

  async listRepositories(token: string): Promise<RemoteRepositorySummary[]> {
    type GhRepo = {
      id: number;
      name: string;
      full_name: string;
      default_branch: string;
      private: boolean;
      html_url: string;
      owner: { login: string };
      permissions?: { admin?: boolean; push?: boolean; pull?: boolean };
    };
    const data = await githubRequest<GhRepo[]>(
      token,
      '/user/repos?per_page=50&sort=updated&affiliation=owner,collaborator,organization_member'
    );
    return data.map((r) => ({
      id: r.id,
      owner: r.owner.login,
      name: r.name,
      fullName: r.full_name,
      defaultBranch: r.default_branch,
      private: r.private,
      permissions: {
        admin: Boolean(r.permissions?.admin),
        push: Boolean(r.permissions?.push),
        pull: Boolean(r.permissions?.pull ?? true),
      },
      htmlUrl: r.html_url,
    }));
  },

  async listBranches(token: string, owner: string, repo: string) {
    assertValidRepoIdentifiers(owner, repo);

    type GhRepoMeta = {
      default_branch: string;
      permissions?: { push?: boolean };
    };
    type GhBranchItem = {
      name: string;
      protected: boolean;
      commit: { sha: string; url: string };
    };
    type GhCommitDetail = {
      sha: string;
      commit: {
        message: string;
        author: { name: string; date: string };
      };
    };

    const [repoMeta, rawBranches] = await Promise.all([
      githubRequest<GhRepoMeta>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
      ),
      githubRequest<GhBranchItem[]>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=60`
      ),
    ]);

    const defaultBranch = repoMeta.default_branch || 'main';
    const canPush = Boolean(repoMeta.permissions?.push);

    const enriched = await Promise.all(
      rawBranches.map(async (b): Promise<RemoteBranchRecord> => {
        let message = 'Commit metadata unavailable';
        let author = 'Unknown';
        let date = new Date().toISOString();
        let syncStatus: RemoteBranchRecord['syncStatus'] =
          b.name === defaultBranch ? 'synced' : 'unknown';
        let aheadBy = 0;
        let behindBy = 0;

        try {
          const commitInfo = await githubRequest<GhCommitDetail>(
            token,
            `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(b.commit.sha)}`
          );
          message = (commitInfo.commit.message || '').split('\n')[0];
          author = commitInfo.commit.author?.name || 'GitHub User';
          date = commitInfo.commit.author?.date || date;
        } catch {
          // Keep minimal commit SHA when detailed commit lookup fails
        }

        if (b.name !== defaultBranch) {
          try {
            const cmp = await githubRequest<{
              status: 'ahead' | 'behind' | 'diverged' | 'identical';
              ahead_by: number;
              behind_by: number;
            }>(
              token,
              `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${encodeURIComponent(defaultBranch)}...${encodeURIComponent(b.name)}`
            );
            aheadBy = cmp.ahead_by ?? 0;
            behindBy = cmp.behind_by ?? 0;
            syncStatus = cmp.status === 'identical' ? 'synced' : cmp.status;
          } catch {
            syncStatus = 'unknown';
          }
        }

        return {
          name: b.name,
          isProtected: Boolean(b.protected),
          isDefault: b.name === defaultBranch,
          latestCommit: {
            sha: b.commit.sha.slice(0, 7),
            message,
            author,
            date,
          },
          syncStatus,
          aheadBy,
          behindBy,
        };
      })
    );

    return { defaultBranch, canPush, branches: enriched };
  },

  async createBranch(
    token: string,
    owner: string,
    repo: string,
    branchName: string,
    fromBranch?: string
  ): Promise<RemoteBranchRecord> {
    assertValidRepoIdentifiers(owner, repo);
    assertValidRemoteBranchName(branchName);

    const repoMeta = await githubRequest<{
      default_branch: string;
      permissions?: { push?: boolean };
    }>(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);

    if (repoMeta.permissions && repoMeta.permissions.push === false) {
      throw new GitProviderError(
        403,
        'FORBIDDEN',
        'Your GitHub account only has read access to this repository and cannot create branches.'
      );
    }

    const baseBranch = fromBranch?.trim() || repoMeta.default_branch || 'main';
    assertValidRemoteBranchName(baseBranch);

    const refData = await githubRequest<{ object: { sha: string } }>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(baseBranch)}`
    );

    await githubRequest(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: `refs/heads/${branchName.trim()}`,
          sha: refData.object.sha,
        }),
      }
    );

    return {
      name: branchName.trim(),
      isProtected: false,
      isDefault: false,
      latestCommit: {
        sha: refData.object.sha.slice(0, 7),
        message: `Branched from ${baseBranch}`,
        author: 'GitHub',
        date: new Date().toISOString(),
      },
      syncStatus: 'synced',
      aheadBy: 0,
      behindBy: 0,
    };
  },
};
