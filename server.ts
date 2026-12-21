import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSessionToken,
  getRedirectUri,
  getSessionEntry,
  getSessionToken,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
  type GitHubUserSummary,
} from './server/oauthHelpers.ts';
import {
  GitProviderError,
  githubProviderAdapter,
} from './server/gitProvider.ts';

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_SCOPE = 'repo read:user';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function isOAuthConfigured(): boolean {
  return Boolean(
    process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET']
  );
}

// 1. Return GitHub authorization URL and set browser-bound state nonce cookie
app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['GITHUB_CLIENT_ID'];
  const clientSecret = process.env['GITHUB_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    res.status(400).json({
      configured: false,
      error:
        'GitHub OAuth is not configured on this server. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets to connect real GitHub repositories.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: GITHUB_SCOPE,
    state,
  });
  res.json({
    configured: true,
    url: `${GITHUB_AUTHORIZE_URL}?${params.toString()}`,
  });
});

// 2. OAuth Callback - register BOTH with and without trailing slash
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error =
    typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code =
    typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state =
    typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state.'));
    return;
  }

  try {
    const tokenResp = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env['GITHUB_CLIENT_ID'] || '',
        client_secret: process.env['GITHUB_CLIENT_SECRET'] || '',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(
        tokenData.error_description || tokenData.error || 'Token exchange failed'
      );
    }

    let userSummary: GitHubUserSummary | null = null;
    try {
      const userResp = await fetch('https://api.github.com/user', {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${tokenData.access_token}`,
          'User-Agent': 'Terraform-Visual-Studio',
        },
      });
      if (userResp.ok) {
        const u = (await userResp.json()) as {
          login: string;
          name?: string | null;
          avatar_url?: string | null;
        };
        userSummary = {
          login: u.login,
          name: u.name ?? null,
          avatarUrl: u.avatar_url ?? null,
        };
      }
    } catch {
      // Non-fatal user profile lookup failure
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSessionToken(sessionId, tokenData.access_token, userSummary);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('GitHub OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'GitHub token exchange failed.'));
  }
});

// 3. Auth status (never exposes access token to client)
app.get('/api/auth/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const entry = getSessionEntry(sid);
  res.json({
    oauthConfigured: isOAuthConfigured(),
    connected: Boolean(entry),
    provider: entry ? entry.provider : null,
    user: entry?.user ?? null,
    callbackPath: '/auth/callback',
  });
});

// 4. Logout (CSRF origin check enforced)
app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. Git Repositories (real GitHub API via server session token)
app.get('/api/git/repos', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({
      connected: false,
      code: 'UNAUTHENTICATED',
      error: 'GitHub is not connected. Connect GitHub OAuth to load remote repositories.',
    });
    return;
  }

  try {
    const repos = await githubProviderAdapter.listRepositories(token);
    res.json({ connected: true, provider: 'github', repos });
  } catch (err) {
    if (err instanceof GitProviderError) {
      if (err.status === 401) {
        deleteSessionToken(sid);
        res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      }
      res.status(err.status).json({
        connected: err.status !== 401,
        code: err.code,
        error: err.message,
      });
      return;
    }
    res.status(500).json({
      code: 'PROVIDER_ERROR',
      error: 'Failed to fetch GitHub repositories.',
    });
  }
});

// 6. Git Branches for repository
app.get('/api/git/branches', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({
      connected: false,
      code: 'UNAUTHENTICATED',
      error: 'GitHub is not connected. Authenticate to list remote branches.',
    });
    return;
  }

  const owner = typeof req.query['owner'] === 'string' ? req.query['owner'].trim() : '';
  const repo = typeof req.query['repo'] === 'string' ? req.query['repo'].trim() : '';
  if (!owner || !repo) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'Both owner and repo query parameters are required.',
    });
    return;
  }

  try {
    const result = await githubProviderAdapter.listBranches(token, owner, repo);
    res.json({
      connected: true,
      provider: 'github',
      owner,
      repo,
      ...result,
    });
  } catch (err) {
    if (err instanceof GitProviderError) {
      if (err.status === 401) {
        deleteSessionToken(sid);
        res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      }
      res.status(err.status).json({
        connected: err.status !== 401,
        code: err.code,
        error: err.message,
      });
      return;
    }
    res.status(500).json({
      code: 'PROVIDER_ERROR',
      error: 'Failed to fetch remote branches.',
    });
  }
});

// 7. Create Remote Branch on GitHub (CSRF origin check enforced)
app.post('/api/git/branches', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const token = getSessionToken(sid);
  if (!token) {
    res.status(401).json({
      connected: false,
      code: 'UNAUTHENTICATED',
      error: 'GitHub is not connected.',
    });
    return;
  }

  const body = (req.body ?? {}) as {
    owner?: unknown;
    repo?: unknown;
    branchName?: unknown;
    fromBranch?: unknown;
  };
  const owner = typeof body.owner === 'string' ? body.owner.trim() : '';
  const repo = typeof body.repo === 'string' ? body.repo.trim() : '';
  const branchName = typeof body.branchName === 'string' ? body.branchName.trim() : '';
  const fromBranch = typeof body.fromBranch === 'string' ? body.fromBranch.trim() : undefined;

  if (!owner || !repo || !branchName) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'owner, repo, and branchName are required.',
    });
    return;
  }

  try {
    const branch = await githubProviderAdapter.createBranch(
      token,
      owner,
      repo,
      branchName,
      fromBranch
    );
    res.status(201).json({ ok: true, branch });
  } catch (err) {
    if (err instanceof GitProviderError) {
      if (err.status === 401) {
        deleteSessionToken(sid);
        res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      }
      res.status(err.status).json({
        code: err.code,
        error: err.message,
      });
      return;
    }
    res.status(500).json({
      code: 'PROVIDER_ERROR',
      error: 'Failed to create branch on GitHub.',
    });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Terraform Visual Studio server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
