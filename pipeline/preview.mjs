// Draw each city's busiest scheduled patterns in its own geographic frame.
export function preview(city, lines) {
  const [cx, cy] = city.center
  const scale = Math.cos((cy * Math.PI) / 180)
  const [w, s, e, n] = city.bbox
  const width = Math.min(0.32, (e - w) * scale)
  const height = Math.min(0.17, n - s)
  const project = ([x, y]) => [
    Math.round(400 + (800 * (x - cx) * scale) / width),
    Math.round(185 + (370 * (cy - y)) / height),
  ]
  const paths = [...lines.values()]
    .filter((l) => l.patterns.length)
    .sort((a, b) => b.patterns[0].trips - a.patterns[0].trips)
  const draw = (line, i) => {
    const p = line.patterns[0]
    const pts = p.shapes[0]?.points ?? p.stops.map((s) => s.point)
    if (!pts.length) return ''
    const points = pts.filter((_, j) => j % 3 === 0 || j === pts.length - 1).map(project)
    const prominent = i < 4
    const dots = prominent
      ? p.stops
          .filter((_, j) => j % 5 === 0)
          .map((s) => {
            const [x, y] = project(s.point)
            return `<circle cx="${x}" cy="${y}" r="4" fill="white" stroke-width="2.5"/>`
          })
          .join('')
      : ''
    return (
      '<g opacity="' +
      (prominent ? 1 : 0.27) +
      '"><polyline fill="none" stroke-width="' +
      (prominent ? 5 : 2.5) +
      '" points="' +
      points.join(' ') +
      '"/>' +
      dots +
      '</g>'
    )
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 370" stroke="' +
    city.accent +
    '" stroke-linecap="round" stroke-linejoin="round">' +
    paths.map(draw).reverse().join('') +
    '</svg>'
  )
}
