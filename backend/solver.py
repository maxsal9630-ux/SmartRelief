from typing import Dict, Any, List
import networkx as nx

def _build_graph(payload: Dict[str, Any]) -> nx.DiGraph:
    G = nx.DiGraph()
    for n in payload.get("nodes", []):
        G.add_node(n["id"], supply=int(n.get("supply", 0)))
    for e in payload.get("edges", []):
        cap = max(0, int(e.get("capacity", 0)))
        if e.get("closed"):
            cap = 0
        cost = float(e.get("cost", 1.0))
        G.add_edge(e["from_id"], e["to_id"], capacity=cap, cost=cost)
    return 

def solve(payload: Dict[str, Any]) -> Dict[str, Any]:
    objective = payload.get("objective", "maxflow")
    G = _build_graph(payload)
    total_supply = sum(max(0, G.nodes[n]["supply"]) for n in G.nodes)
    total_demand = -sum(min(0, G.nodes[n]["supply"]) for n in G.nodes)
    flows: List[Dict[str, Any]] = []
    delivered = 0

    if objective == "maxflow":
        GG = nx.DiGraph()
        GG.add_nodes_from(G.nodes(data=True))
        GG.add_edges_from((u, v, d) for u, v, d in G.edges(data=True))
        SRC = "__src__"
        SNK = "__snk__"
        GG.add_node(SRC)
        GG.add_node(SNK)
        for n, data in G.nodes(data=True):
            s = int(data.get("supply", 0))
            if s > 0:
                GG.add_edge(SRC, n, capacity=s, cost=0)
            elif s < 0:
                GG.add_edge(n, SNK, capacity=abs(s), cost=0)
        flow_value, flow_dict = nx.maximum_flow(GG, SRC, SNK, capacity="capacity")
        delivered = int(flow_value)
        for u, v in G.edges():
            f = int(flow_dict.get(u, {}).get(v, 0))
            if f > 0:
                flows.append({"from": u, "to": v, "flow": f})
    else:
        H = nx.DiGraph()
        for n, data in G.nodes(data=True):
            s = int(data.get("supply", 0))
            H.add_node(n, demand=-s)  # <-- THIS is the key fix

        for u, v, d in G.edges(data=True):
            cap = int(d.get("capacity", 0))
            cst = float(d.get("cost", 1.0))
            H.add_edge(u, v, capacity=cap, weight=cst)
        try:
            cost, flow_dict = nx.network_simplex(H)
        except Exception:
            cost, flow_dict = 0, {}
        delivered = 0
        for n, data in H.nodes(data=True):
            incoming = sum(flow_dict.get(u, {}).get(n, 0) for u in H.predecessors(n))
            delivered += int(incoming)
        for u, v in G.edges():
            f = int(flow_dict.get(u, {}).get(v, 0))
            if f > 0:
                flows.append({"from": u, "to": v, "flow": f})

    unmet = max(0, total_demand - delivered)
    critical_edges = []
    for u, v, d in G.edges(data=True):
        cap = d.get("capacity", 0)
        f = next((x["flow"] for x in flows if x["from"] == u and x["to"] == v), 0)
        util = (f / cap) if cap else 0.0
        if cap > 0 and f > 0:
            critical_edges.append({"from": u, "to": v, "utilization": util})
    critical_edges.sort(key=lambda x: x["utilization"], reverse=True)
    return {
        "delivered": delivered,
        "total_supply": total_supply,
        "unmet_demand": unmet,
        "flows": flows,
        "critical_edges": critical_edges[:5],
    }

def ops_brief(graph: Dict[str, Any], result: Dict[str, Any]) -> str:
    flows = result.get("flows", [])
    crit = result.get("critical_edges", [])
    delivered = result.get("delivered", 0)
    unmet = result.get("unmet_demand", 0)
    role = {}
    for n in graph.get("nodes", []):
        s = int(n.get("supply", 0))
        role[n["id"]] = "Depot" if s > 0 else ("Shelter" if s < 0 else "Transit")
    top = sorted(flows, key=lambda f: f["flow"], reverse=True)[:5]
    routes_lines = []
    for f in top:
        routes_lines.append(f"- Send ~{f['flow']} units via {f['from']} -> {f['to']} ({role.get(f['from'],'?')} -> {role.get(f['to'],'?')}).")
    bottleneck_lines = []
    for e in crit[:3]:
        pct = int(round(100*e["utilization"]))
        bottleneck_lines.append(f"- {e['from']} -> {e['to']} at {pct}% utilization.")
    invest = []
    if unmet > 0:
        invest.append(f"- Add capacity to top bottleneck to reduce unmet demand (~{unmet}).")
    if flows:
        invest.append("- Add an alternate path from high-traffic depot to demanded shelter.")
    if not flows:
        invest.append("- No feasible routes yet. Add edges and rerun.")
    summary = [
        f"Plan Overview  Delivered: {delivered}  Unmet demand: {unmet}",
        "",
        "Primary Routes",
        *(routes_lines or ["- No flow yet; add edges and re-run."]),
        "",
        "Bottlenecks",
        *(bottleneck_lines or ["- None observed."]),
        "",
        "Suggested Actions",
        *invest
    ]
    return "\n".join(summary)
