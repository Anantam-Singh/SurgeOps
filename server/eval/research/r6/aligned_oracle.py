"""Round 6: adds the demo generator's own forecast (column 'oracle') to the aligned rows (dv/DB_aligned/db.csv, written by
r6/dbrows_aligned.js). With the clock on the generator's hour boundary, every model hour is exactly one generator hour."""
import os, sys, io, contextlib
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); RESEARCH = os.path.dirname(HERE)
sys.path.insert(0, HERE)
with contextlib.redirect_stdout(io.StringIO()): import demo_oracle as D
p = os.path.join(RESEARCH, "dv", "DB_aligned", "db.csv")
d = pd.read_csv(p)
oracle = np.array([np.floor(D.lam_gen(s, c, t - D.HOUR, 1.0) + 0.5) for s, c, t in zip(d.areaName, d.category, d.t)])
if "oracle" in d and np.array_equal(d.oracle.to_numpy(float), oracle):
    print("oracle column already there and identical")
else:
    d["oracle"] = oracle; d.to_csv(p, index=False); print("oracle column written")
