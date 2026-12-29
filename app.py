#!/usr/bin/env python3
"""szl-anatomy — the living anatomy, made reproducible.

Back end: reads ONLY the public chain (no secrets, no local state):
  /healthz          — liveness
  /api/mesh         — the mesh registry (nodes, roles, feed directions)
  /api/brain        — the brain's latest cycle receipt + promoted version
  /api/receipts     — receipt chain, optionally bounded by limit
  /api/census       — the measured-honesty census legs
  /api/benchmark    — the silicon-sweep legs (joules/token measured)
  /api/graph        — the estate graph
Front end: one page — the organism rendered live from the chain.

Run:  uvicorn app:app --port 7860   (or the Dockerfile)
Headline cards read the packaged feed. The chain table requests a bounded
sample from the public dataset. Unavailable results stay UNKNOWN.
"""
import json, re, urllib.request
from urllib.parse import quote
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles

DS = "SZLHOLDINGS/frontier-54-runs"
HF = "https://huggingface.co"
app = FastAPI(title="szl-anatomy", version="1.0.0")

def _get(url, timeout=12):
    # Public data only. A Space credential must never determine public output.
    req = urllib.request.Request(url, headers={"User-Agent": "szl-anatomy/1.1"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        if r.status != 200 or 'rel="next"' in r.headers.get("Link", ""):
            raise ValueError("incomplete upstream response")
        data = r.read(4_194_305)
        if len(data) > 4_194_304:
            raise ValueError("upstream response too large")
        return json.loads(data)


def _tree(sub, revision="main"):
    return _get(f"{HF}/api/datasets/{DS}/tree/{revision}/{sub}?recursive=true&limit=1000")


def _file(path, revision="main"):
    if any(part in ("", ".", "..") for part in path.split("/")):
        raise ValueError("invalid source path")
    return _get(f"{HF}/datasets/{DS}/resolve/{revision}/{quote(path, safe='/')}")


def _fail_closed(e):
    raise HTTPException(status_code=503, detail={
        "error": "chain_unavailable",
        "honesty": "This page serves receipts only. It fails closed rather than showing cached or fabricated data.",
        "cause": type(e).__name__})

@app.get("/healthz")
def healthz():
    return {"ok": True, "service": "szl-anatomy", "version": app.version}

@app.get("/api/mesh")
def mesh():
    try:
        return _file("mesh/mesh.json")
    except Exception as e:
        _fail_closed(e)

@app.get("/api/brain")
def brain():
    try:
        receipts = [f["path"] for f in _tree("receipts") if f["path"].endswith(".json")]
    except Exception as e:
        _fail_closed(e)  # the chain itself is unreachable -> 503 is correct here
    cycles = sorted([p for p in receipts if "brain-cycle" in p or "nano-step" in p or "brain2-cycle" in p])
    if not cycles:
        return {"status": "NO_CYCLES_YET",
                "honesty": "the brains are training; no cycle receipt has been published yet. No state is claimed until a receipt exists.",
                "running": ["szl-brain-v33", "szl-brain-2c", "szl-nano-2"]}
    try:
        latest = _file(cycles[-1])
        return {"latest_cycle_receipt": latest, "receipt_path": cycles[-1]}
    except Exception as e:
        _fail_closed(e)

@app.get("/api/receipts")
def receipts(limit: int | None = Query(default=None, ge=1, le=32)):
    try:
        revision = _get(f"{HF}/api/datasets/{DS}")["sha"]
        if not re.fullmatch("[0-9a-f]{40}", revision):
            raise ValueError("missing revision")
        files = sorted(f["path"] for f in _tree("receipts", revision)
                       if f["type"] == "file" and f["path"].startswith("receipts/")
                       and f["path"].endswith(".json"))
        selected = files if limit is None else files[-limit:]
        rows = []
        for p in selected:
            try:
                rows.append({"path": p, "data": _file(p, revision)})
            except Exception:
                if limit is not None:
                    raise
                rows.append({"path": p, "data": None, "status": "UNREADABLE"})
        return {"count": len(rows), "receipts": rows, "revision": revision,
                "truncated": len(files) > len(rows)}
    except Exception as e:
        _fail_closed(e)


@app.get("/api/census")
def census():
    try:
        legs = [f["path"] for f in _tree("census") if f["path"].endswith(".json")]
        return {"legs": [_file(p) for p in legs]}
    except Exception as e:
        _fail_closed(e)

@app.get("/api/benchmark")
def benchmark():
    try:
        legs = [f["path"] for f in _tree("benchmark") if f["path"].endswith(".json")]
    except Exception as e:
        _fail_closed(e)
    if not legs:
        return {"status": "NO_BENCHMARK_LEGS_YET",
                "honesty": "the silicon-sweep legs are running; no benchmark receipt has been published yet."}
    try:
        return {"legs": [_file(p) for p in legs]}
    except Exception as e:
        _fail_closed(e)

@app.get("/api/graph")
def graph():
    try:
        return _get(f"{HF}/datasets/SZLHOLDINGS/estate-graph/resolve/main/estate-graph.json")
    except Exception as e:
        _fail_closed(e)

app.mount("/", StaticFiles(directory="/app/static", html=True), name="static")
