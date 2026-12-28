"""Minimal FastAPI stub. Routers, configuration and the database session follow in later steps."""

from fastapi import FastAPI

app = FastAPI(title="ProofLoop API")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
