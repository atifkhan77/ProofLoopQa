"""Minimal FastAPI stub. Routers follow in later steps."""

from fastapi import FastAPI

app = FastAPI(title="ProofLoop API")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
