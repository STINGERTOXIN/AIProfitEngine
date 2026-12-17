// Local Miniflare D1 model only. Never deploy. No real transport.
export default {async fetch(request, env) {
  const db = env.TEST_DB;
  const {op, app, owner, now=0} = await request.json();
  let result;
  switch (op) {
    case 'init':
      await db.batch([
        db.prepare('CREATE TABLE legacy(app INTEGER PRIMARY KEY)'),
        db.prepare("CREATE TABLE claim(app INTEGER PRIMARY KEY, owner TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('intent','accepted','review')), expires INTEGER NOT NULL)"),
        db.prepare("CREATE TABLE token(app INTEGER PRIMARY KEY, owner TEXT NOT NULL CHECK(owner != 'fail'))")
      ]);
      result = true;
      break;
    case 'attempt': {
      // A new claim and token are committed together. An existing token prevents replay.
      const results = await db.batch([
        db.prepare("INSERT INTO claim SELECT ?,?,'intent',? WHERE NOT EXISTS(SELECT 1 FROM legacy WHERE app=?) ON CONFLICT(app) DO NOTHING").bind(app,owner,now+10,app),
        db.prepare("INSERT INTO token SELECT app,owner FROM claim WHERE app=? AND owner=? AND state='intent' AND expires>? AND NOT EXISTS(SELECT 1 FROM token WHERE app=?) AND NOT EXISTS(SELECT 1 FROM legacy WHERE app=?)").bind(app,owner,now,app,app)
      ]);
      result = results[0].meta.changes === 1 && results[1].meta.changes === 1;
      break;
    }
    case 'legacy':
      await db.prepare('INSERT INTO legacy VALUES(?)').bind(app).run();
      result = true;
      break;
    case 'accept':
      result = (await db.prepare("UPDATE claim SET state='accepted' WHERE app=? AND owner=? AND state='intent' AND expires>?").bind(app,owner,now).run()).meta.changes;
      break;
    case 'recover':
      result = (await db.prepare("UPDATE claim SET state='review' WHERE state='intent' AND expires<=?").bind(now).run()).meta.changes;
      break;
    case 'snapshot':
      result = {
        claims:(await db.prepare('SELECT * FROM claim ORDER BY app').all()).results,
        tokens:(await db.prepare('SELECT * FROM token ORDER BY app').all()).results
      };
      break;
    case 'missing':
      await db.prepare('DROP TABLE legacy').run();
      result = true;
      break;
    default: return new Response('unknown operation',{status:400});
  }
  return Response.json(result);
}};
