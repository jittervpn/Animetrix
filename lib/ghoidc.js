// Verifica tokens OIDC de GitHub Actions (firmados por GitHub): permite que un flujo de este repo
// llame a la API sin guardar ningún secreto compartido.
import crypto from 'node:crypto';

const ISS = 'https://token.actions.githubusercontent.com';
let jwks = null, jwksAt = 0;

async function keyFor(kid) {
  if (!jwks || Date.now() - jwksAt > 3600e3 || !jwks.keys?.some((k) => k.kid === kid)) {
    const r = await fetch(`${ISS}/.well-known/jwks`, { signal: AbortSignal.timeout(10000) });
    jwks = await r.json(); jwksAt = Date.now();
  }
  return jwks.keys?.find((k) => k.kid === kid) || null;
}

/**
 * true si el encabezado Authorization trae un token válido de GitHub para el flujo `workflow`
 * del repo `repo` en la rama `ref`, pedido con la audiencia `audience`.
 */
export async function fromGithubWorkflow(req, { repo, workflow, audience, ref = 'main' }) {
  const tok = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  const [h, p, sig] = tok.split('.');
  if (!h || !p || !sig) return false;
  let head, claims;
  try { head = JSON.parse(Buffer.from(h, 'base64url')); claims = JSON.parse(Buffer.from(p, 'base64url')); } catch { return false; }
  if (head.alg !== 'RS256') return false;
  let jwk;
  try { jwk = await keyFor(head.kid); } catch { return false; }
  if (!jwk) return false;
  let ok = false;
  try { ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(sig, 'base64url')); } catch { return false; }
  const now = Date.now() / 1000;
  const r = repo.toLowerCase();
  return ok
    && claims.iss === ISS
    && (Array.isArray(claims.aud) ? claims.aud.includes(audience) : claims.aud === audience)
    && Number(claims.exp) > now - 30 && Number(claims.nbf || 0) < now + 60
    && String(claims.repository || '').toLowerCase() === r
    && claims.ref === `refs/heads/${ref}`
    && String(claims.workflow_ref || '').toLowerCase().startsWith(`${r}/.github/workflows/${workflow}@`);
}
