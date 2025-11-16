import { useEffect, useState } from 'react'
import { fetchCSV } from '../utils/csv'

export function useTownData() {
  const [towns, setTowns] = useState([])

  useEffect(() => {
    let live = true
    Promise.all([
      fetchCSV('/towns.csv'),
      fetchCSV('/Connecticut_ZCTA.csv'),
      fetchCSV('/events_blizzard_ct.csv'),
      fetchCSV('/events_outage_ct_2023.csv'),
      fetchCSV('/events_wildfire.csv')
    ]).then(([base, svi, blizzard, outage, fire]) => {
      if (!live) return

      const index = (rows, keyField = 'town') =>
        Object.fromEntries(rows.map(r => [r[keyField]?.toLowerCase(), r]))

      const sviMap = index(svi, 'town')
      const blizzardMap = index(blizzard, 'town')
      const outageMap = index(outage, 'town')
      const fireMap = index(fire, 'town')

      const enriched = base.map(row => {
        const town = row.town?.toLowerCase()
        return {
          id: row.town,
          name: row.town,
          households: Number(row.households) || 0,
          population: Number(row.population) || Number(row.households) || 0,
          lat: Number(row.lat),
          lon: Number(row.lon),
          vuln: Number(sviMap[town]?.vuln_index) || 0,
          blizzard: Number(blizzardMap[town]?.severity) || 0,
          outage: Number(outageMap[town]?.outage_score) || 0,
          fire: Number(fireMap[town]?.risk) || 0
        }
      }).filter(t => !Number.isNaN(t.lat) && !Number.isNaN(t.lon))

      setTowns(enriched)
    })

    return () => { live = false }
  }, [])

  return towns
}
