S='sign-in.js';A='access.js';B='browser.js';C='credential-store.js';T='turns.js'
part=int(sys.argv[2])
P=[
('state unchecked',B,'      url.searchParams.get("state") === state;','      true;'),
('PKCE dropped: verifier not sent',A,'      code_verifier: verifier,\n',''),
('PKCE dropped: no challenge',A,'    code_challenge: challenge,\n    code_challenge_method: "S256",\n',''),
('listening on all addresses',B,'server.listen(0, "127.0.0.1",','server.listen(0, "0.0.0.0",'),
('token in an argument (linux)',C,'''        ...["service", SERVICE, "camp", key]
      ],
      input: secret''','''        ...["service", SERVICE, "camp", key], secret
      ],
      input: secret'''),
('token in an argument (windows)',C,"args: onWindows(`Put('${SERVICE}:${key}', '${label}')`),","args: [secret, ...onWindows(`Put('${SERVICE}:${key}', '${label}')`)],"),
('lock never expires',T,'if (left > 0 && left <= LONGEST && running(Number(pid))) return true;','return true;'),
('lock: time limit removed, dead program still noticed',T,'left > 0 && left <= LONGEST && ',''),
('lock: dead program not noticed',T,' && running(Number(pid))',''),
('lock: no second look after taking',T,'if (others(folder, name, file).length === 0) mine = file;','if (file) mine = file;'),
('no lock on renewals',S,'renewing ??= turn(name, RENEWAL, renewed).finally','renewing ??= renewed().finally'),
('store not read again in the turn',S,'if (good(kept)) {','if (false) {'),
('token in a file',S,'    return held;\n  }\n\n  const lasting','    fs.writeFileSync(path.join(os.tmpdir(), "x.log"), JSON.stringify(kept));\n    return held;\n  }\n\n  const lasting'),
('token in the shared folder, base64',S,'    return held;\n  }\n\n  const lasting','    fs.writeFileSync(path.join(folder, "x"), Buffer.from(kept.access).toString("base64"));\n    return held;\n  }\n\n  const lasting'),
('token in a log line',S,'    return held;\n  }\n\n  const lasting','    console.error(held.access);\n    return held;\n  }\n\n  const lasting'),
('error text passed on',S,'return sorry(e instanceof Failed ? e.reason : "unexpected");','return { ...sorry(e.reason ?? "unexpected"), detail: String(e.cause ?? e) };'),
('error text kept from the network',A,'''    throw new Failed(
      WRONG_CLOCK.includes(e?.cause?.code) ? "clock" : "no-answer"
    );''','''    const f = new Failed(
      WRONG_CLOCK.includes(e?.cause?.code) ? "clock" : "no-answer"
    ); process.stderr.write(e.message); throw f;'''),
('token in a web address',A,'await net.fetch(url, {','await net.fetch(named.has("authorization") ? url + "?t=" + encodeURIComponent(named.get("authorization")) : url, {'),
('token on the page',S,'        NAMES\n      ]','        NAMES, held.access\n      ]'),
('redirects followed',A,'redirect: "manual"','redirect: "follow"'),
('program name dropped',A,'  named.set("User-Agent", PROGRAM);\n',''),
('endpoints not checked',A,'if (!expected(url, address, origin)) throw','if (!expected(url, address, origin) && false) throw'),
('any team endpoint taken',A,'if (!expected(url, address, origin)) throw','if (!expected(url, address)) throw'),
('issuer not compared',A,'if (![server, origin + folder, host + folder].includes(about.issuer))','if (!about.issuer)'),
('resource not compared',A,'|| !covers(camp.resource, address)',''),
('http allowed',A,'    url.protocol !== "https:" ||\n    url.username','    url.username'),
('Host not checked',B,'      request.headers.host === here &&\n',''),
('disconnect not told to other apps',S,'            fs.writeFileSync(markFile,','            if (0) fs.writeFileSync(markFile,'),
('disconnect leaves the store',S,'removed: await store.remove(name) }','removed: true }'),
('refused renewal tried again',S,'        dead.add(kept.refresh ?? kept.access);\n',''),
('401 loops',S,'tries < 3','tries < 30'),
('memory-only says it is kept',S,'text: held?.stored\n','text: held\n'),
('write not read back',C,'return (await read(key)).value === value;','return true;'),
('time limit on the page removed',B,'const timer = setTimeout(() => hear(null), limit);','const timer = null;'),
('RFC 9207 iss ignored',A,'if (from === undefined ? signIn.namesItself : from !== signIn.issuer)','if (false)'),
('path escape',S,'if (!at.startsWith("/") || !href.startsWith(`${address}/`))','if (!at.startsWith("/"))'),
('token shape unchecked',A,'typeof value === "string" && PLAIN.test(value);','typeof value === "string";'),
('request time limit removed',A,'signal: AbortSignal.timeout(net.timeout)','signal: undefined'),
]
for i,(n,f,a,b) in enumerate(P):
    s=open(R+'/'+O+f).read(); assert s.count(a)==1,(n,s.count(a))
if part<9:
    for p in P[part::4]: plant(*p)
