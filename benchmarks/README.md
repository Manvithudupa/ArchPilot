# Performance benchmarks

Run:

```bash
npm run bench
```

The script creates temporary repositories with 20, 200, and 1200 files. Each
repository has services, routes, helpers, and tests. It measures:

- initialization;
- first full analysis;
- incremental analysis with no file changes;
- context generation;
- readiness generation;
- files reused from the index;
- SQLite backend;
- process RSS after context generation and peak RSS.

Results are written to `benchmarks/results/latest.json` and
`benchmarks/results/latest.md`.

These are local wall-clock measurements from one machine. They are not a speed
guarantee. Run the benchmark on the target platform before you make a
performance claim.
