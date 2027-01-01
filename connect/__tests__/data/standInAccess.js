/**
 * Stands in for Cloudflare Access and a camp's Shoresh behind it, on this computer: a real server
 * on 127.0.0.1, reached by `fetch` for the made-up camp's and team's names alone (any other name
 * throws, so nothing goes online). It answers as Cloudflare's pages say
 * (https://developers.cloudflare.com/cloudflare-one/access-controls/authenticate-agents/), checks
 * PKCE itself, and takes each renewal token once.
 */
const http = require("http");
const crypto = require("crypto");

const TEAM = "https://made-up-camp.cloudflareaccess.com";

async function standInAccess(address = "https://camp.example") {
  const camp = new URL(address);
  const access = {
    address,
    requests: [], // { method, url, headers, body }
    issued: [], // every token ever given out
    renewals: 0,
    pages: 0,
    letIn: true, // is the person on the People list?
    works: true, // does the camp take the tokens it gave?
    change: {}, // a path here answers with this instead: { status, headers, body } or a function
    about: {}, // laid over the sign-in server's own page about itself
    campAbout: {} // and over the camp's
  };
  const codes = new Map();
  const good = new Map(); // token -> "access" or "refresh"
  const json = (status, body, headers = {}) => ({
    status,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
  const give = () => {
    const token = {
      access_token: `oauth:access-${crypto.randomBytes(16).toString("hex")}`,
      refresh_token: `oauth:renewal-${crypto.randomBytes(16).toString("hex")}`
    };
    access.issued.push(token.access_token, token.refresh_token);
    good.set(token.access_token, "access");
    good.set(token.refresh_token, "refresh");
    return json(200, { ...token, token_type: "bearer", expires_in: 900 });
  };
  const no = (error) => json(400, { error });

  const answers = {
    "/.well-known/cloudflare-access-protected-resource/": () =>
      json(200, {
        resource: camp.origin,
        authorization_servers: [TEAM],
        ...access.campAbout
      }),
    "/.well-known/oauth-authorization-server": () =>
      json(200, {
        issuer: new URL(TEAM).host,
        authorization_endpoint: `${TEAM}/oauth/authorization`,
        token_endpoint: `${TEAM}/oauth/token`,
        registration_endpoint: `${TEAM}/oauth/registration`,
        revocation_endpoint: `${TEAM}/oauth/revoke`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        ...access.about
      }),
    "/oauth/registration": ({ body }) => {
      const { redirect_uris: uris } = JSON.parse(body);
      return uris.every((u) => /^http:\/\/127\.0\.0\.1:\d+\/answer$/.test(u))
        ? json(201, { client_id: "made-up-client", redirect_uris: uris })
        : no("invalid_redirect_uri");
    },
    // The page the person signs in on: here, signed in at once.
    "/oauth/authorization": ({ url }) => {
      access.pages++;
      const asked = Object.fromEntries(url.searchParams);
      if (asked.code_challenge_method !== "S256" || !asked.code_challenge)
        return no("invalid_request");
      const code = crypto.randomBytes(16).toString("hex");
      codes.set(code, asked);
      const back = new URL(asked.redirect_uri);
      back.searchParams.set("code", code);
      back.searchParams.set("state", asked.state);
      return { status: 302, headers: { Location: back.href }, body: "" };
    },
    "/oauth/token": ({ body }) => {
      const asked = Object.fromEntries(new URLSearchParams(body));
      if (asked.grant_type === "refresh_token") {
        access.renewals++;
        if (!access.letIn || good.get(asked.refresh_token) !== "refresh")
          return no("invalid_grant");
        good.delete(asked.refresh_token);
        return give();
      }
      const begun = codes.get(asked.code);
      codes.delete(asked.code);
      const challenge = crypto
        .createHash("sha256")
        .update(asked.code_verifier ?? "")
        .digest("base64url");
      return access.letIn &&
        begun?.code_challenge === challenge &&
        begun.redirect_uri === asked.redirect_uri &&
        begun.resource === asked.resource
        ? give()
        : no("invalid_grant");
    },
    "/oauth/revoke": ({ body }) => {
      good.delete(new URLSearchParams(body).get("token"));
      return json(200, {});
    }
  };

  function answer(request) {
    const { url, headers } = request;
    const changed = access.change[url.pathname];
    if (changed)
      return typeof changed === "function" ? changed(request) : changed;
    if (answers[url.pathname]) return answers[url.pathname](request);
    const token = (headers.authorization ?? "").replace(/^Bearer /, "");
    if (access.works && access.letIn && good.get(token) === "access")
      return json(200, { asked: url.pathname });
    return json(
      401,
      { error: "invalid_token" },
      {
        "WWW-Authenticate": `Bearer realm="OAuth", error="invalid_token", resource_metadata="${camp.origin}/.well-known/cloudflare-access-protected-resource/"`
      }
    );
  }

  const server = http.createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    const { "x-asked-host": host, ...headers } = request.headers;
    const asked = {
      method: request.method,
      url: new URL(request.url, `https://${host}`),
      headers,
      body
    };
    access.requests.push(asked);
    const said = await answer(asked);
    response.writeHead(said.status, said.headers);
    response.end(said.body);
  });
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  access.fetch = (text, options = {}) => {
    const url = new URL(text);
    if (![camp.origin, TEAM].includes(url.origin))
      throw new Error(`The stand-in was asked for ${url.origin}`);
    const headers = new Headers(options.headers);
    headers.set("x-asked-host", url.host);
    return fetch(
      `http://127.0.0.1:${server.address().port}${url.pathname}${url.search}`,
      { ...options, headers }
    );
  };
  // The person's browser: opens the page, is sent back, and keeps what it was left with.
  access.left = [];
  const visits = [];
  access.browse = async (page) => {
    const said = await access.fetch(page, { redirect: "manual" });
    const back = said.headers.get("location");
    if (back) access.visit(back);
    return !!back; // a page that turned the request down is no sign-in page
  };
  access.visit = (back) =>
    visits.push(
      fetch(back).then(
        async (r) => access.left.push(await r.text()),
        () => access.left.push("(no answer)")
      )
    );
  // Every page the browser was left with, once it has read them all.
  access.pagesLeft = async () => {
    await Promise.all(visits);
    return access.left;
  };
  access.endAllTokens = () => good.clear();
  access.close = () =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  return access;
}

module.exports = { standInAccess, TEAM };
