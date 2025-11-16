from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Literal, Dict, Any
from .solver import solve

class Node(BaseModel):
    id: str
    lat: float
    lng: float
    supply: int = 0

class Edge(BaseModel):
    id: str
    from_id: str
    to_id: str
    capacity: int
    cost: float = 1.0
    closed: bool = False

class GraphPayload(BaseModel):
    nodes: List[Node]
    edges: List[Edge]
    objective: Literal["maxflow", "mincost"] = "maxflow"

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

@app.post("/solve")
def solve_endpoint(payload: GraphPayload) -> Dict[str, Any]:
    data = payload.model_dump()
    return solve(data)

@app.post("/ops_brief")
def ops_brief_endpoint(payload: GraphPayload) -> Dict[str, Any]:
    data = payload.model_dump()
    res = solve(data)
    from solver import ops_brief
    return {"result": res, "brief": ops_brief(data, res)}
