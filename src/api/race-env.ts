// For tests: an env whose D1 runs `meanwhile` once, just before the first
// statement whose SQL contains `marker` executes. That puts a concurrent
// request at an exact point inside a route, between the reads it does and
// the batch it writes, so a race reproduces every time.
export function raceEnv(env: Env, marker: string, meanwhile: () => Promise<void>): Env {
  let fired = false;
  const run = async () => {
    if (fired) return;
    fired = true;
    await meanwhile();
  };
  const wrap = (stmt: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(stmt, {
      get(target, prop) {
        if (prop === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
        if (prop === "all" || prop === "first" || prop === "run" || prop === "raw") {
          return async (...args: unknown[]) => {
            await run();
            return (target[prop] as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        const value = Reflect.get(target, prop, target) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const db = new Proxy(env.DB, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          const stmt = target.prepare(sql);
          return sql.includes(marker) ? wrap(stmt) : stmt;
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...env, DB: db };
}
