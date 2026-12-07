// Local stand-in for the three GitHub OAuth endpoints the app calls (no new dependencies: node:http only).
//   GET  /login/oauth/authorize    -> 302 to `${redirect_uri}?code=<one-time code>&state=<state>` for the queued user
//   POST /login/oauth/access_token -> { access_token } for a valid, unused code issued to this client
//   GET  /user                     -> { id, login, avatar_url } for `Authorization: Bearer <token>`
// Test-only control endpoints:
//   POST /__test__/next-user {login, id, avatar_url?} -> the user the next authorize call logs in (consumed once)
//   DELETE /__test__/next-user                        -> no queued user: authorize answers 400 (stops a login midway)
//   GET  /avatars/<login>.svg                         -> local avatar image, so the browser never loads github.com
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const AVATAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#4078c0"/></svg>';

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  if ((req.headers["content-type"] ?? "").includes("application/json")) {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

/**
 * Starts the mock on 127.0.0.1:<port> and resolves with { url, close }.
 * Only the given client id/secret are accepted, codes are single-use and bound to client + redirect_uri.
 */
export function startMockGithub({ port, clientId, clientSecret }) {
  let nextUser = null;
  const codes = new Map(); // code -> { user, clientId, redirectUri }
  const tokens = new Map(); // access token -> user

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (req.method === "POST" && url.pathname === "/__test__/next-user") {
        const body = await readBody(req);
        const id = Number(body.id);
        if (typeof body.login !== "string" || !body.login || !Number.isInteger(id) || id <= 0) {
          return sendJson(res, 400, { error: "login (string) and id (positive integer) are required" });
        }
        const origin = `http://127.0.0.1:${server.address().port}`;
        nextUser = {
          id,
          login: body.login,
          avatar_url: typeof body.avatar_url === "string" ? body.avatar_url : `${origin}/avatars/${encodeURIComponent(body.login)}.svg`,
        };
        return sendJson(res, 200, nextUser);
      }

      if (req.method === "DELETE" && url.pathname === "/__test__/next-user") {
        nextUser = null;
        return sendJson(res, 200, {});
      }

      if (req.method === "GET" && url.pathname.startsWith("/avatars/")) {
        res.writeHead(200, { "Content-Type": "image/svg+xml" });
        return res.end(AVATAR_SVG);
      }

      if (req.method === "GET" && url.pathname === "/login/oauth/authorize") {
        const redirectUri = url.searchParams.get("redirect_uri");
        const state = url.searchParams.get("state");
        if (url.searchParams.get("client_id") !== clientId || !redirectUri || !state) {
          return sendJson(res, 400, { error: "invalid authorize request" });
        }
        if (!nextUser) return sendJson(res, 400, { error: "no user queued: POST /__test__/next-user first" });
        const code = randomBytes(16).toString("hex");
        codes.set(code, { user: nextUser, clientId, redirectUri });
        nextUser = null;
        const location = new URL(redirectUri);
        location.searchParams.set("code", code);
        location.searchParams.set("state", state);
        res.writeHead(302, { Location: location.toString() });
        return res.end();
      }

      if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
        const body = await readBody(req);
        const grant = codes.get(body.code);
        // Single use: the code is burnt even when the rest of the request is wrong (GitHub behaves the same way).
        if (grant) codes.delete(body.code);
        if (body.client_id !== clientId || body.client_secret !== clientSecret) {
          return sendJson(res, 200, { error: "incorrect_client_credentials" });
        }
        if (!grant || grant.redirectUri !== body.redirect_uri) {
          return sendJson(res, 200, { error: "bad_verification_code" });
        }
        const accessToken = `mock_${randomBytes(16).toString("hex")}`;
        tokens.set(accessToken, grant.user);
        return sendJson(res, 200, { access_token: accessToken, token_type: "bearer", scope: "read:user" });
      }

      if (req.method === "GET" && url.pathname === "/user") {
        const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
        const user = match ? tokens.get(match[1]) : undefined;
        if (!user) return sendJson(res, 401, { message: "Bad credentials" });
        return sendJson(res, 200, user);
      }

      return sendJson(res, 404, { message: "Not Found" });
    } catch {
      return sendJson(res, 500, { message: "mock github error" });
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(port), "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
