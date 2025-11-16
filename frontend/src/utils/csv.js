export async function fetchCSV(url){
  const txt = await (await fetch(url)).text();
  const lines = txt.trim().split(/\r?\n/);
  const headers = lines[0].split(',').map(h=>h.trim());
  return lines.slice(1).map(line=>{
    const cells = line.split(',').map(x=>x.trim());
    const row = {};
    headers.forEach((h,i)=>row[h] = cells[i] ?? '');
    return row;
  });
}
