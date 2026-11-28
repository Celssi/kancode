import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  AuthorizeRequest,
  authorizationServerMetadata,
  clientAuthenticated,
  clientCredentials,
  mcpChallenge,
  protectedResourceMetadata,
  redirectWith,
  sha256,
  validRedirectUri,
  verifyPkce,
} from './oauth.ts';

const origin = 'https://kancode.example';

test('metadata points the MCP resource at Kancode itself', () => {
  const resource = protectedResourceMetadata(origin);
  assert.equal(resource.resource, `${origin}/api/mcp`);
  assert.deepEqual(resource.authorization_servers, [origin]);
  const server = authorizationServerMetadata(origin);
  assert.equal(server.issuer, origin);
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
  assert.match(
    mcpChallenge(origin),
    /resource_metadata="https:\/\/kancode\.example\/\.well-known\/oauth-protected-resource\/api\/mcp"/
  );
});

test('PKCE S256 accepts the matching verifier only', () => {
  const verifier = 'a'.repeat(43) + '-._~';
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  assert.equal(verifyPkce(verifier, challenge), true);
  assert.equal(verifyPkce(`${verifier}x`, challenge), false);
  assert.equal(verifyPkce('short', challenge), false);
});

test('redirect URIs: https, loopback http and app schemes only', () => {
  assert.equal(
    validRedirectUri('https://claude.ai/api/mcp/auth_callback'),
    true
  );
  assert.equal(validRedirectUri('http://localhost:33418/callback'), true);
  assert.equal(validRedirectUri('http://127.0.0.1:5000/cb'), true);
  assert.equal(validRedirectUri('cursor://anysphere.cursor-mcp/oauth'), true);
  assert.equal(validRedirectUri('http://evil.example/cb'), false);
  assert.equal(validRedirectUri('https://x.example/cb#frag'), false);
  assert.equal(validRedirectUri('javascript:alert(1)'), false);
  assert.equal(validRedirectUri('not a url'), false);
});

test('redirects carry the code and state, keeping existing params', () => {
  const url = new URL(
    redirectWith('https://c.example/cb?x=1', {
      code: 'kcc_abc',
      state: 's t',
      error: undefined,
    })
  );
  assert.equal(url.searchParams.get('x'), '1');
  assert.equal(url.searchParams.get('code'), 'kcc_abc');
  assert.equal(url.searchParams.get('state'), 's t');
  assert.equal(url.searchParams.has('error'), false);
});

test('client credentials come from Basic auth or the form', () => {
  const basic = Buffer.from('id%201:se%3Acret').toString('base64');
  assert.deepEqual(clientCredentials(new URLSearchParams(), `Basic ${basic}`), {
    clientId: 'id 1',
    secret: 'se:cret',
  });
  assert.deepEqual(
    clientCredentials(new URLSearchParams('client_id=a&client_secret=b'), null),
    { clientId: 'a', secret: 'b' }
  );
});

test('public clients need no secret; confidential ones need the right one', () => {
  assert.equal(
    clientAuthenticated({ authMethod: 'none', secretHash: null }, null),
    true
  );
  const confidential = {
    authMethod: 'client_secret_post',
    secretHash: sha256('kcs_right'),
  } as const;
  assert.equal(clientAuthenticated(confidential, 'kcs_right'), true);
  assert.equal(clientAuthenticated(confidential, 'kcs_wrong'), false);
  assert.equal(clientAuthenticated(confidential, null), false);
});

test('authorization requests require PKCE S256', () => {
  const base = {
    response_type: 'code',
    client_id: 'c',
    redirect_uri: 'https://c.example/cb',
    code_challenge: 'x'.repeat(43),
    code_challenge_method: 'S256',
  };
  assert.equal(AuthorizeRequest.safeParse(base).success, true);
  assert.equal(
    AuthorizeRequest.safeParse({ ...base, code_challenge_method: 'plain' })
      .success,
    false
  );
  assert.equal(
    AuthorizeRequest.safeParse({ ...base, code_challenge: undefined }).success,
    false
  );
});
