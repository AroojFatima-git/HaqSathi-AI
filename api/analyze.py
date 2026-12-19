from fastapi import FastAPI

from api.index import analyze as analyze_profile
from api.schemas import AnalyzeResponse

app = FastAPI(title="HaqSathi Analyze Function")
app.add_api_route(
    "/",
    analyze_profile,
    methods=["POST"],
    response_model=AnalyzeResponse,
)
app.add_api_route(
    "/api/analyze",
    analyze_profile,
    methods=["POST"],
    response_model=AnalyzeResponse,
)
