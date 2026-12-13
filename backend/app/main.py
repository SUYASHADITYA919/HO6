from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes import router

app = FastAPI(
    title="TrueTrace API",
    description="Zero-hallucination code intelligence, grounded in your repo's graph",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


@app.get("/")
async def root():
    return {"message": "TrueTrace backend is running. Visit /docs for OpenAPI UI."}


@app.get("/api/health")
async def api_health():
    return {"status": "ok"}