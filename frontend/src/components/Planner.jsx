import React, { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { SCENARIOS, computeTownDemand } from '../scenarios'
import { fetchCSV } from '../utils/csv'

function haversine(a, b){
  const R = 6371e3
  const toRad = (x)=>x*Math.PI/180
  const φ1 = toRad(a.lat), φ2 = toRad(b.lat)
  const Δφ = toRad(b.lat - a.lat)
  const Δλ = toRad(b.lon - a.lon)
  const s = Math.sin(Δφ/2)**2 + Math.cos(φ1)*Math.cos(φ2)*Math.sin(Δλ/2)**2
  return 2*R*Math.asin(Math.sqrt(s))
}

export default function Planner(){
  const mapRef = useRef(null)
  const [nodes, setNodes] = useState([])
  const [flows, setFlows] = useState([])
  const [objective, setObjective] = useState('maxflow')
  const [useBackend, setUseBackend] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [scenario, setScenario] = useState('flood')
  const [severity, setSeverity] = useState(1)
  const [loadingTowns, setLoadingTowns] = useState(false)
  const [allTowns, setAllTowns] = useState([])
  const [townQuery, setTownQuery] = useState('')
  const [selectedTownId, setSelectedTownId] = useState('')
  
  useEffect(() => {
  if (mapRef.current) return

  const map = L.map('planner-map', { zoomControl: true }).setView([41.6, -72.7], 8)
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18
  }).addTo(map)

    map.on('click', (e) => {
      const id = `N${nodes.length + 1}`
      setNodes(prev => [
        ...prev,
        {
          id,
          lat: e.latlng.lat,
          lon: e.latlng.lng,
          kind: 'town',
          amount: 100,
          baseHouseholds: 1000
        }
      ])
    })

    mapRef.current = map

    setTimeout(() => {
      map.invalidateSize()
    }, 200)
  }, []) 


  useEffect(() => {
    const map = mapRef.current
    if(!map) return
    map.eachLayer(layer => {
      if(layer instanceof L.TileLayer) return
      map.removeLayer(layer)
    })
    nodes.forEach(n => {
      const marker = L.marker([n.lat, n.lon], { draggable: true })
        .addTo(map)
        .bindTooltip(`${n.id} ${n.kind === 'center' ? `(+${n.amount})` : `(-${n.amount})`}`)
      marker.on('dragend', ev => {
        const { lat, lng } = ev.target.getLatLng()
        setNodes(prev => prev.map(x => x.id === n.id ? { ...x, lat, lon: lng } : x))
      })
      marker.on('contextmenu', () => {
        setNodes(prev => prev.map(x => x.id === n.id ? toggleKind(x) : x))
      })
    })
    flows.forEach(f => {
      const u = nodes.find(n => n.id === f.fromId)
      const v = nodes.find(n => n.id === f.toId)
      if(!u || !v) return
      L.polyline([[u.lat,u.lon],[v.lat,v.lon]], { weight: Math.min(10, 2 + f.amount/200), opacity: 0.9 })
        .addTo(map)
        .bindTooltip(`${f.fromId} → ${f.toId}: ${f.amount}`)
    })
  }, [nodes, flows])

  const centers = useMemo(() => nodes.filter(n => n.kind === 'center'), [nodes])
  const towns   = useMemo(() => nodes.filter(n => n.kind === 'town'), [nodes])

  const totals = useMemo(() => {
    const supply = centers.reduce((s,n)=>s+Math.max(0,Number(n.amount)||0),0)
    const demand = towns.reduce((s,n)=>s+Math.max(0,Number(n.amount)||0),0)
    return { supply, demand }
  }, [centers, towns])

  function toggleKind(n){
    const next = n.kind === 'town' ? 'center' : 'town'
    const amount = n.amount ?? 100
    return { ...n, kind: next, amount: amount }
  }

  function setAmount(id, val){
    const v = Math.max(0, Math.floor(Number(val) || 0))
    setNodes(prev => prev.map(n => n.id === id ? { ...n, amount: v } : n))
  }

  function removeNode(id){
    setNodes(prev => prev.filter(n => n.id !== id))
    setFlows(prev => prev.filter(f => f.fromId !== id && f.toId !== id))
  }

  function clearAll(){ setNodes([]); setFlows([]) }

  function runPlanGreedy(){
    const c = centers.map(x => ({...x, remaining: Math.max(0, x.amount)}))
    const t = towns.map(x => ({...x, remaining: Math.max(0, x.amount)}))
    const out = []
    t.sort((a,b)=>b.remaining - a.remaining)
    for(const town of t){
      while(town.remaining > 0){
        const viable = c.filter(cc => cc.remaining > 0)
        if(!viable.length) break
        viable.sort((a,b) => haversine(a,town) - haversine(b,town))
        const best = viable[0]
        const ship = Math.min(best.remaining, town.remaining)
        if(ship <= 0) break
        best.remaining -= ship
        town.remaining -= ship
        out.push({ fromId: best.id, toId: town.id, amount: ship })
      }
    }
    setFlows(out)
  }

  function buildPayload(){
    const nodePayload = nodes.map(n => ({
      id: n.id,
      lat: n.lat,
      lng: n.lon,
      supply: n.kind === 'center'
        ? Math.max(0, Number(n.amount) || 0)
        : -Math.max(0, Number(n.amount) || 0)
    }))
    const edges = []
    for (const c of centers){
      const cAmt = Math.max(0, Number(c.amount) || 0)
      for (const t of towns){
        const tAmt = Math.max(0, Number(t.amount) || 0)
        const cap = Math.max(1, Math.min(cAmt, tAmt) || 1)
        edges.push({
          id: `${c.id}->${t.id}`,
          from_id: c.id,
          to_id: t.id,
          capacity: cap,
          cost: haversine(c, t),
          closed: false
        })
      }
    }
    return { objective, nodes: nodePayload, edges }
  }

  async function runPlanBackend(){
    setBusy(true); setError(null)
    try{
      const res = await fetch('http://localhost:8000/solve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload())
      })
      if(!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      const converted = (data.flows || []).map(f => ({
        fromId: f.from, toId: f.to, amount: f.flow
      }))
      setFlows(converted)
    }catch(e){
      setError(`Solve failed: ${e.message}`)
      runPlanGreedy()
    }finally{
      setBusy(false)
    }
  }

  function applyScenarioToTowns(){
    const eventCenter = centers[0] || { lat: 41.6, lon: -72.7 }
    const event = { lat: eventCenter.lat, lon: eventCenter.lon }
    const toKm = m => m/1000
    setNodes(prev => prev.map(n => {
      if (n.kind !== 'town') return n
      const distKm = toKm(haversine(n, event))
      const households = Math.max(0, Number(n.baseHouseholds || 1000))
      const amt = computeTownDemand({
        event: { ...event, distKm },
        scenarioKey: scenario,
        households,
        severity
      })
      return { ...n, amount: amt }
    }))
  }

  async function loadCTTowns(){
    setLoadingTowns(true)
    try{
      const rows = await fetchCSV('/towns.csv')
      const newTowns = rows.map(r => ({
        id: r.town,
        name: r.town,
        lat: Number(r.lat),
        lon: Number(r.lon),
        households: Number(r.households)||0,
        vuln: r.vulnerability_index ? Number(r.vulnerability_index) : 0
      })).filter(n => !Number.isNaN(n.lat) && !Number.isNaN(n.lon))
      setAllTowns(newTowns)
      setSelectedTownId(newTowns[0]?.id || '')
    }catch(e){
      setError(`Load towns failed: ${e.message}`)
    }finally{
      setLoadingTowns(false)
    }
  }

  const filteredTowns = useMemo(()=>{
    const q = townQuery.trim().toLowerCase()
    if(!q) return allTowns
    return allTowns.filter(t => t.name.toLowerCase().includes(q))
  },[allTowns, townQuery])

  function addSelectedTown(kind){
    const t = allTowns.find(x=>x.id===selectedTownId)
    if(!t) return
    const id = t.name
    const exists = nodes.some(n=>n.id===id)
    const baseHouseholds = t.households||0
    const amount = kind==='center' ? 1000 : 0
    const node = { id, lat:t.lat, lon:t.lon, kind, amount, baseHouseholds }
    setNodes(prev => exists ? prev.map(n=>n.id===id?node:n) : [...prev, node])
    const map = mapRef.current
    if(map) map.setView([t.lat, t.lon], 10)
  }

  function zoomToSelectedTown(){
    const t = allTowns.find(x=>x.id===selectedTownId)
    const map = mapRef.current
    if(t && map) map.setView([t.lat, t.lon], 10)
  }

  return (
    <div className="planner-root">
      <div className="planner-left">
        <div id="planner-map" style={{height: 520}} />
        <div className="planner-hint">
          Click to add a point (right-click to toggle). Or use Town tools to add precise towns/centers.
        </div>
      </div>

      <aside className="planner-side">
        <h3>Planner</h3>

        <div className="planner-controls" style={{ marginBottom: 8 }}>
          <label style={{ display: 'block', marginBottom: 6 }}>
            Objective:&nbsp;
            <select value={objective} onChange={e => setObjective(e.target.value)}>
              <option value="maxflow">Minimize Unmet (Max Flow)</option>
              <option value="mincost">Minimize Distance-Weighted Cost</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={useBackend}
              onChange={e => setUseBackend(e.target.checked)}
            />
            &nbsp;Use backend solver
          </label>
          {error && <div style={{ color: '#c00', marginTop: 6 }}>{error}</div>}
        </div>

        <div className="planner-controls" style={{ marginTop: 8 }}>
          <label>Scenario:&nbsp;
            <select value={scenario} onChange={e=>setScenario(e.target.value)}>
              <option value="wildfire">Wildfire</option>
              <option value="blizzard">Blizzard</option>
              <option value="flood">Flood</option>
            </select>
          </label>
          <label style={{ marginLeft: 8 }}>
            Severity:&nbsp;
            <input
              type="number" min="0.1" max="3" step="0.1"
              value={severity}
              onChange={e=>setSeverity(Number(e.target.value))}
              style={{ width: 70 }}
            />
          </label>
          <button onClick={applyScenarioToTowns} style={{ marginLeft: 8 }}>
            Apply to Towns
          </button>
        </div>

        <div className="planner-controls" style={{ marginTop: 8 }}>
          <button
            onClick={() => useBackend ? runPlanBackend() : runPlanGreedy()}
            disabled={!nodes.length || busy}
          >
            {busy ? 'Running…' : 'Run Plan'}
          </button>
          <button onClick={clearAll} style={{marginLeft:8}}>Clear</button>
        </div>

        <div className="planner-controls" style={{ marginTop: 8 }}>
          <button onClick={loadCTTowns} disabled={loadingTowns}>
            {loadingTowns ? 'Loading towns…' : 'Load CT Towns (real households)'}
          </button>
          <div style={{fontSize:12, opacity:.7, marginTop:4}}>Loaded towns: {allTowns.length}</div>
        </div>

        <div className="planner-controls" style={{ marginTop: 8 }}>
          <input
            type="text"
            placeholder="Search town..."
            value={townQuery}
            onChange={e=>setTownQuery(e.target.value)}
            style={{width:'100%', marginBottom:6}}
          />
          <select
            value={selectedTownId}
            onChange={e=>setSelectedTownId(e.target.value)}
            style={{width:'100%', height:34}}
          >
            {filteredTowns.map(t=>(
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <div style={{display:'flex', gap:8, marginTop:6}}>
            <button onClick={()=>addSelectedTown('town')}>Add as Town</button>
            <button onClick={()=>addSelectedTown('center')}>Add as Center</button>
            <button onClick={zoomToSelectedTown} style={{marginLeft:'auto'}}>Zoom</button>
          </div>
        </div>

        <div className="planner-totals">
          <div><strong>Total Supply:</strong> {totals.supply}</div>
          <div><strong>Total Demand:</strong> {totals.demand}</div>
          <div><strong>Unmet (est):</strong> {Math.max(0, totals.demand - totals.supply)}</div>
        </div>

        <h4>Node Summary</h4>
        <table className="planner-table">
          <thead>
            <tr><th>ID</th><th>Type</th><th>Amount</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {nodes.map(n => (
              <tr key={n.id}>
                <td><code>{n.id}</code></td>
                <td>{n.kind === 'center' ? 'Center' : 'Town'}</td>
                <td>
                  <input
                    type="number"
                    value={n.amount}
                    min="0"
                    onChange={e => setAmount(n.id, e.target.value)}
                  />
                </td>
                <td>
                  <button onClick={() => removeNode(n.id)} style={{ color: '#a00' }}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <h4>Flows</h4>
        <ul className="planner-list">
          {flows.length === 0 ? <li>No flows yet.</li> :
            flows.map((f,i) => <li key={i}><code>{f.fromId}</code> → <code>{f.toId}</code> : {f.amount}</li>)
          }
        </ul>
      </aside>
    </div>
  )
}