import React, { useEffect, useMemo, useState } from 'react'
import { Bar } from 'react-chartjs-2'
import Planner from './components/Planner'
import { SCENARIOS, computeTownDemand } from './scenarios'
import {
  Chart as ChartJS,
  BarElement, CategoryScale, LinearScale, Tooltip, Legend
} from 'chart.js'
ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend)
import { useTownData } from './hooks/useTownData'

function haversine(a, b){
  const R = 6371e3
  const toRad = (x)=>x*Math.PI/180
  const φ1 = toRad(a.lat), φ2 = toRad(b.lat)
  const Δφ = toRad(b.lat - a.lat)
  const Δλ = toRad(b.lon - a.lon)
  const s = Math.sin(Δφ/2)**2 + Math.cos(φ1)*Math.cos(φ2)*Math.sin(Δλ/2)**2
  return 2*R*Math.asin(Math.sqrt(s))
}
const toKm = m => m/1000

function gini(values){
  const x = [...values].map(v => Math.max(0, Number(v) || 0)).sort((a,b)=>a-b)
  const n = x.length
  if(n === 0) return 0
  const sum = x.reduce((s,v)=>s+v,0)
  if(sum === 0) return 0
  const mean = sum / n
  let weighted = 0
  for(let i=0;i<n;i++){ weighted += (n - i) * x[i] }
  return 1 + (1/n) - (2 * weighted) / (n * n * mean)
}

export default function App(){
  const [tab, setTab] = useState('quick')
  const qtTowns = useTownData()
  const [townId, setTownId] = useState(null)
  const [scenario, setScenario] = useState('flood')
  const [severity, setSeverity] = useState(1)
  const [totalResources, setTotalResources] = useState(500000)
  const [household, setHousehold] = useState(3)
  const [equityOn, setEquityOn] = useState(false)
  const [equityBoost, setEquityBoost] = useState(0.4)
  const [manualResource, setManualResource] = useState(true)

  useEffect(()=>{
    if(!townId && qtTowns.length>0) setTownId(qtTowns[0].id)
    if(townId && qtTowns.length>0 && !qtTowns.some(t=>t.id===townId)){
      setTownId(qtTowns[0].id)
    }
  },[qtTowns, townId])

  const towns = qtTowns
  const eventCenter = { lat: 41.6, lon: -72.7 }

  const withNeed = useMemo(()=>{
    return towns.map(t=>{
      const distKm = toKm(haversine({lat:t.lat,lon:t.lon}, eventCenter))
      const need = computeTownDemand({
        event:{...eventCenter, distKm},
        scenarioKey: scenario,
        households: t.households,
        severity
      })
      return { ...t, need }
    })
  },[towns, scenario, severity])

  useEffect(() => {
    if (!manualResource) {
      const sum = withNeed.reduce((s, t) => s + (t.need || 0), 0)
      const capped = Math.min(500000, Math.round(sum || 10000))
      setTotalResources(capped)
    }
  }, [manualResource, withNeed])

  const totals = useMemo(()=>{
    const totalNeed = withNeed.reduce((s,t)=>s+(t.need||0),0)
    const totalHH   = withNeed.reduce((s,t)=>s+(t.households||0),0)
    return { totalNeed, totalHH }
  },[withNeed])

  const allocations = useMemo(() => {
  const { totalNeed, totalHH } = totals
  if (totalResources <= 0 || (equityOn ? (totalNeed === 0 && totalHH === 0) : totalNeed === 0)) {
    return withNeed.map(t => ({ id: t.id, allocated: 0 }))
  }

  const maxNeed = Math.max(...withNeed.map(t => t.need || 0))
  const maxHH = Math.max(...withNeed.map(t => t.households || 0))

  return withNeed.map(t => {
    const nf = maxNeed > 0 ? (t.need || 0) / maxNeed : 0
    const pf = maxHH > 0 ? (t.households || 0) / maxHH : 0
    const frac = equityOn
      ? ((1 - equityBoost) * nf + equityBoost * pf)
      : nf
    return { id: t.id, allocated: Math.floor(frac * totalResources) }
  })
}, [withNeed, totals, totalResources, equityOn, equityBoost])


  const town = useMemo(()=>{
    return withNeed.find(t => t.id === townId) || withNeed[0] || { id:'', name:'', households:0, population:0, need:0 }
  },[withNeed, townId])

  const selectedAllocated = allocations.find(a => a.id === town.id)?.allocated ?? 0
  const perHousehold = town.households>0 ? selectedAllocated / town.households : 0
  const householdEstimate = Math.max(0, Math.round(perHousehold * household))

  const topActions =
    scenario === 'flood'
      ? ['Move suplies to higher ground','Distribute waterproof kits','Coordinate volunteer transport']
      : scenario === 'blizzard'
      ? ['Warm shelters and heating kits','Clear critical routes','Check on neighbors']
      : ['Air quality masks and water','Evacuation info','Set up distribution hubs']

  const chartData = useMemo(() => ({
    labels: allocations.map(a => a.id),
    datasets: [
      { label: equityOn ? 'Allocated (Equity blend)' : 'Allocated (Need-based)', data: allocations.map(a => a.allocated) }
    ]
  }), [allocations, equityOn])

  const equityMetric = useMemo(() => gini(allocations.map(a=>a.allocated)), [allocations])

  const downloadCSV = () => {
    const rows = [
      ['Town','Households','Need','Allocated','Mode','Lambda','Scenario','Severity'],
      ...withNeed.map(t => {
        const alloc = allocations.find(a=>a.id===t.id)?.allocated ?? 0
        return [t.name, t.households, t.need, alloc, equityOn?'equity':'need', equityBoost, scenario, severity]
      })
    ]
    const csv = rows.map(r=>r.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ct_allocation_${Date.now()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="app">
      <header>
        <h1>SmartRelief Simulator</h1>
        <div style={{marginLeft:'auto', display:'flex', gap:8}}>
          <button onClick={()=>setTab('quick')}   disabled={tab==='quick'}>Quick Mode</button>
          <button onClick={()=>setTab('planner')} disabled={tab==='planner'}>Planner Mode</button>
        </div>
      </header>

      <div className="content-quick" style={{display: tab==='quick' ? 'flex' : 'none'}}>
        <section className="card" style={{width:420}}>
          <h2>Quick Mode — Personal View</h2>

          <div style={{fontSize:12, opacity:.7, marginBottom:6}}>Loaded towns: {qtTowns.length}</div>

          <label>
            Town
            <select value={townId || ''} onChange={e=>setTownId(e.target.value)}>
              {withNeed.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>

          <div className="controls-row" style={{marginTop:8}}>
            <label>Scenario&nbsp;
              <select value={scenario} onChange={e=>setScenario(e.target.value)}>
                <option value="flood">Flood</option>
                <option value="blizzard">Blizzard</option>
                <option value="wildfire">Wildfire</option>
              </select>
            </label>
            <label style={{marginLeft:8}}>
              Severity: {severity.toFixed(1)}
              <input type="range" min="0.5" max="3" step="0.1" value={severity}
                     onChange={e=>setSeverity(Number(e.target.value))} />
            </label>
          </div>

          <label style={{ display: 'block', marginBottom: 4 }}>
            <input
              type="checkbox"
              checked={manualResource}
              onChange={e => setManualResource(e.target.checked)}
            />
            &nbsp;Let me set total resources manually
          </label>

          {manualResource ? (
            <label>
              Total resources available: {totalResources.toLocaleString()}
              <input
                type="range"
                min="1000"
                max="500000"
                step="500"
                value={totalResources}
                onChange={e => setTotalResources(Number(e.target.value))}
              />
            </label>
          ) : (
            totalResources < 500000 && (
              <div style={{ fontSize: 13, padding: '4px 0' }}>
                Total resources auto-set to: {totalResources.toLocaleString()}
              </div>
            )
          )}

          <label>
            Household size
            <input type="number" min="1" max="10" value={household}
                   onChange={e=>setHousehold(Number(e.target.value))} />
          </label>

          <div style={{marginTop:10, paddingTop:10, borderTop:'1px solid #eee'}}>
            <label style={{display:'flex', alignItems:'center', gap:8}}>
              <input type="checkbox" checked={equityOn} onChange={e=>setEquityOn(e.target.checked)} />
              Enable Equity Blend 
            </label>
            <label>
              Equity Boost λ: {equityBoost.toFixed(2)}
              <input type="range" min="0" max="1" step="0.05"
                     value={equityBoost}
                     onChange={e=>setEquityBoost(Number(e.target.value))}
                     disabled={!equityOn}
              />
              <small style={{opacity:.7}}>
                λ = 0 → pure need; λ = 1 → pure population - adjust to balance equity 
              </small>
            </label>
          </div>
        </section>

        <section className="card" style={{flex:1}}>
          <h3>{town.name || '—'} — Snapshot</h3>
          <p>Households: {Number(town.households||0).toLocaleString()}</p>
          <p>Estimated scenario need: {Number(town.need||0).toLocaleString()}</p>
          <p>Allocated to town: {Number(selectedAllocated).toLocaleString()}</p>
          <p>Estimated aid for your household: {householdEstimate} units</p>

          <h4>Top suggested actions</h4>
          <ol>
            {topActions.slice(0,3).map((a,i)=><li key={i}>{a}</li>)}
          </ol>

          <div style={{marginTop:12, display:'flex', gap:8, alignItems:'center'}}>
            <button onClick={downloadCSV}>Download CSV</button>
            <div style={{marginLeft:'auto', fontSize:13, opacity:.8}}>
              Equity (Gini): {equityMetric.toFixed(2)} {equityOn && <span title="Lower is more equal">↓</span>}
            </div>
          </div>
        </section>
      </div>

      <div style={{padding:'0 20px 20px', display: tab==='quick' ? 'block' : 'none'}}>
        <section className="card" style={{width:'100%', marginBottom: 16}}>
          <h3>Allocation by Town — {equityOn ? 'Equity Blend' : 'Need-based'}</h3>
          <div style={{height:340}}>
            <Bar
              data={chartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  x: { ticks: { maxRotation: 60, minRotation: 0 } },
                  y: { beginAtZero: true }
                }
              }}
            />
          </div>
        </section>
      </div>

      <div className="content-quick" style={{display: tab==='planner' ? 'block' : 'none'}}>
        <section className="card" style={{width:'100%'}}>
          <Planner />
        </section>
      </div>

      <footer style={{padding:12, textAlign:'center'}}></footer>
    </div>
  )
}
