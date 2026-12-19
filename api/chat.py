from fastapi import FastAPI

from api.index import chat as chat_message
from api.schemas import ChatResponse

app = FastAPI(title="HaqSathi Chat Function")
app.add_api_route(
    "/",
    chat_message,
    methods=["POST"],
    response_model=ChatResponse,
)
app.add_api_route(
    "/api/chat",
    chat_message,
    methods=["POST"],
    response_model=ChatResponse,
)
