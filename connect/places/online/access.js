/**
 * What Cloudflare Access is asked, and what of its answers is believed: its managed OAuth, as
 * https://developers.cloudflare.com/cloudflare-one/access-controls/authenticate-agents/ shows it,
 * by RFC 9728 (where to sign in), 8414 (its addresses), 7591 (naming this program), 7636 (PKCE),
 * 8707 (which camp a token is for) and 7009 (taking it back). A failure is a Failed with a reason
 * alone: nothing Access or the network said goes further, since it could hold a token.
 */
const crypto = require("crypto");

class Failed extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

// Cloudflare can turn away a program that doesn't name itself (its Browser Integrity Check).
const PROGRAM =
  "Shoresh-Connector/1.0 (connects a camp's AI app to its Shoresh)";
const MOST = 64 * 1024; // of any answer about signing in
const TEAM = /^[a-z0-9-]+\.cloudflareaccess\.com$/;
// A token as a header can carry it: any other would be quoted in the error of the request it broke.
const PLAIN = /^[\x21-\x7e]+$/;
const BUSY = ["server_error", "temporarily_unavailable"];
const WRONG_CLOCK = ["CERT_NOT_YET_VALID", "CERT_HAS_EXPIRED"];

/** The camp's whole address, or a Failed: https, and nothing in it but a host and a path. */
function campAddress(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Failed("address");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    /[?#]/.test(text)
  )
    throw new Failed("address");
  return url.origin + url.pathname.replace(/\/+$/, "");
}

function httpsUrl(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

const atCamp = (text, address) =>
  httpsUrl(text)?.origin === new URL(address).origin;

/** Is it at the camp's own host, or at Cloudflare's sign-in host for `team` (any, when none)? */
function expected(text, address, team) {
  if (atCamp(text, address)) return true;
  const url = httpsUrl(text);
  return !!url && (team ? url.origin === team : TEAM.test(url.host));
}

/** One request, never following a redirect. Answers its status, headers and whole body. */
async function send(net, url, { headers, most = Infinity, ...rest } = {}) {
  const named = new Headers(headers);
  named.set("User-Agent", PROGRAM);
  if (!named.has("Accept")) named.set("Accept", "application/json");
  try {
    const said = await net.fetch(url, {
      ...rest,
      headers: named,
      redirect: "manual",
      signal: AbortSignal.timeout(net.timeout)
    });
    const parts = [];
    let size = 0;
    for await (const part of said.body ?? []) {
      size += part.length;
      if (size > most) throw new Failed("elsewhere");
      parts.push(part);
    }
    return {
      status: said.status,
      headers: said.headers,
      body: Buffer.concat(parts).toString("utf8")
    };
  } catch (e) {
    if (e instanceof Failed) throw e;
    throw new Failed(
      WRONG_CLOCK.includes(e?.cause?.code) ? "clock" : "no-answer"
    );
  }
}

const silent = (status) => status >= 500 || status === 429;
const moved = (status) => status >= 300 && status < 400;

/** Why the camp sent us on: Access's own sign-in page means its door for programs isn't on. */
function whyMoved(said, url) {
  try {
    const to = new URL(said.headers.get("location"), url);
    return expected(to.href, url) ? "not-on" : "elsewhere";
  } catch {
    return "elsewhere";
  }
}

function parsed(body) {
  try {
    const value = JSON.parse(body);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

async function readJson(net, url) {
  const said = await send(net, url, { most: MOST });
  if (silent(said.status)) throw new Failed("no-answer");
  if (moved(said.status)) throw new Failed("elsewhere");
  if (said.status !== 200) throw new Failed("not-on");
  return parsed(said.body);
}

/** Does what the camp calls itself take in the address asked? Its host, or a folder above it. */
function covers(resource, address) {
  if (!atCamp(resource, address)) return false;
  const whole = `${address}/`;
  return whole.startsWith(`${resource.replace(/\/+$/, "")}/`);
}

/** Where this camp's sign-in is, every address in it checked. */
async function findSignIn(net, address) {
  const asked = await send(net, address, { most: MOST });
  if (silent(asked.status)) throw new Failed("no-answer");
  if (moved(asked.status)) throw new Failed(whyMoved(asked, address));
  const [, at] =
    /\bresource_metadata="([^"]+)"/i.exec(
      asked.headers.get("www-authenticate") ?? ""
    ) || [];
  if (asked.status !== 401 || !at) throw new Failed("not-on");

  if (!atCamp(at, address)) throw new Failed("elsewhere");
  const camp = await readJson(net, at);
  if (typeof camp.resource !== "string" || !covers(camp.resource, address))
    throw new Failed("elsewhere");
  const server = camp.authorization_servers?.[0];
  if (typeof server !== "string" || !expected(server, address))
    throw new Failed("elsewhere");

  const { origin, host, pathname } = new URL(server);
  const folder = pathname.replace(/\/+$/, "");
  const about = await readJson(
    net,
    `${origin}/.well-known/oauth-authorization-server${folder}`
  );
  // RFC 8414 wants the same address back. Cloudflare's own example answers with its sign-in host's
  // bare name: taken from that host alone, just asked over https, and never used as an address.
  const bare = TEAM.test(host) && !folder && about.issuer === host;
  if (![server, origin + folder].includes(about.issuer) && !bare)
    throw new Failed("elsewhere");
  const has = (list, value) => Array.isArray(list) && list.includes(value);
  if (
    !about.registration_endpoint ||
    !has(about.response_types_supported, "code") ||
    !has(about.code_challenge_methods_supported, "S256")
  )
    throw new Failed("not-on");
  for (const url of [
    about.authorization_endpoint,
    about.token_endpoint,
    about.registration_endpoint,
    about.revocation_endpoint ?? about.token_endpoint
  ])
    if (!expected(url, address, origin)) throw new Failed("elsewhere");
  return {
    resource: camp.resource,
    issuer: about.issuer,
    namesItself: about.authorization_response_iss_parameter_supported === true,
    authorize: about.authorization_endpoint,
    register: about.registration_endpoint,
    token: about.token_endpoint,
    revoke: about.revocation_endpoint
  };
}

/** Names this program to Access, for one answer at `answerAt`; answers the name it is given. */
async function register(net, signIn, answerAt) {
  const said = await send(net, signIn.register, {
    method: "POST",
    most: MOST,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Shoresh AI connector",
      redirect_uris: [answerAt],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
      resource: signIn.resource
    })
  });
  if (silent(said.status)) throw new Failed("no-answer");
  if (moved(said.status)) throw new Failed("elsewhere");
  const { client_id: client } = parsed(said.body);
  if (said.status >= 400 || typeof client !== "string" || !PLAIN.test(client))
    throw new Failed("not-on");
  return client;
}

/** PKCE's pair. Cloudflare misreads a challenge that starts with "-" or "_", so none does. */
function makePair() {
  for (;;) {
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto
      .createHash("sha256")
      .update(verifier)
      .digest("base64url");
    if (/^[a-z0-9]/i.test(challenge)) return { verifier, challenge };
  }
}

function signInPage(signIn, { client, answerAt, challenge, state }) {
  const page = new URL(signIn.authorize);
  for (const [name, value] of Object.entries({
    response_type: "code",
    client_id: client,
    redirect_uri: answerAt,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: signIn.resource
  }))
    page.searchParams.set(name, value);
  return page.href;
}

/** What the page answered: its code, or a Failed. The state was checked before it was heard. */
function codeIn(params, signIn) {
  const one = (name) => {
    const all = params.getAll(name);
    if (all.length > 1) throw new Failed("refused");
    return all[0];
  };
  // RFC 9207: an answer that says which server it is from must say this one.
  const from = one("iss");
  if (from === undefined ? signIn.namesItself : from !== signIn.issuer)
    throw new Failed("elsewhere");
  const error = one("error");
  if (error === "access_denied") throw new Failed("closed");
  if (BUSY.includes(error)) throw new Failed("no-answer");
  const code = one("code");
  if (error || !code) throw new Failed("refused");
  return code;
}

/** Asks for a token; `turnedDown` is the reason when Access says no. */
async function askToken(net, url, form, turnedDown) {
  const said = await send(net, url, {
    method: "POST",
    most: MOST,
    body: new URLSearchParams(form)
  });
  if (silent(said.status)) throw new Failed("no-answer");
  if (moved(said.status)) throw new Failed("elsewhere");
  const got = parsed(said.body);
  if (said.status !== 200) {
    // Its own no, or its address is gone. Anything else in between (a firewall's page) said nothing
    // about the sign-in, which is kept.
    const no =
      (typeof got.error === "string" && !BUSY.includes(got.error)) ||
      [404, 405, 410].includes(said.status);
    throw new Failed(no ? turnedDown : "no-answer");
  }
  const token = (value) => typeof value === "string" && PLAIN.test(value);
  if (
    !token(got.access_token) ||
    String(got.token_type).toLowerCase() !== "bearer" ||
    (got.refresh_token !== undefined && !token(got.refresh_token))
  )
    throw new Failed("elsewhere");
  const seconds = Number(got.expires_in);
  return {
    access: got.access_token,
    refresh: got.refresh_token,
    seconds: seconds > 0 ? seconds : 300
  };
}

const exchange = (net, signIn, { client, answerAt, verifier, code }) =>
  askToken(
    net,
    signIn.token,
    {
      grant_type: "authorization_code",
      code,
      client_id: client,
      redirect_uri: answerAt,
      code_verifier: verifier,
      resource: signIn.resource
    },
    "refused"
  );

const renew = (net, kept) =>
  askToken(
    net,
    kept.token,
    {
      grant_type: "refresh_token",
      refresh_token: kept.refresh,
      client_id: kept.client,
      resource: kept.resource
    },
    "ended"
  );

/** Tells Access the sign-in is over (RFC 7009), where it takes that. Its answer changes nothing. */
async function revoke(net, kept) {
  if (!kept.revoke) return;
  try {
    await send(net, kept.revoke, {
      method: "POST",
      most: MOST,
      body: new URLSearchParams({
        token: kept.refresh ?? kept.access,
        client_id: kept.client
      })
    });
  } catch {
    // removed from this computer all the same
  }
}

module.exports = {
  Failed,
  campAddress,
  expected,
  send,
  moved,
  whyMoved,
  findSignIn,
  register,
  makePair,
  signInPage,
  codeIn,
  exchange,
  renew,
  revoke
};
