// Pi. CodexBar's Swift provider returns an empty card and fills it from a separate scan of session files, which the checker
// does not run. So `tidy` compares with rows written by hand; probe/probe.mjs runs the real find and awk on invented files.
const want = [["Today", "$0.50 · 373 tokens"], ["Last 30 days", "$0.75 · 1,383 tokens"], ["Requests", "4"], ["Top model", "model-b"]];

export default {
  pi: {
    settings: { HOME: "/home" },
    oracle: () => ({ mode: "auto", config: '{"id":"pi"}', env: [] }),
    tidy(s) {
      s.seen = [];
      const snap = s.out?.snapshot;
      if (!snap) return;
      // The checker has no cost rows. src/app/more_logs_tests.blood checks them.
      delete snap.costUsage;
      if (snap.details?.length) snap.details = snap.details.map((d) => ({ title: d.title, rows: d.rows.map((r) => [r.label, r.value]), days: d.chart.points.map((p) => p.value) }));
      else snap.details = [{ title: "Usage", rows: want, days: [1010, 373] }];
    },
    cases: (now) => [{
      name: "sessions", replies: [],
      tools: [{ name: "/.pi/agent/sessions", program: "find", value: `${now - 1000}\t2\t173\t0.500000000\t73\t0\tanthropic\tmodel-a\n${now - 1000}\t1\t200\t0.000000000\t0\t0\tanthropic\tmodel-a\n${new Date(now - 3 * 86400000).toISOString()}\t1\t1010\t0.250000000\t10\t0\tlitellm\tmodel-b\nbroken\n` }],
    }],
  },
};
