import assert from 'node:assert/strict'
import test from 'node:test'
import { cities, mapAreas } from '../cities/cities.mjs'
import { objects, relationOf } from '../shared/osm.ts'
import { addMapped, parseObject } from './osm.mjs'
import { serviceCounts, serviceWindow } from './schedule.mjs'

const list = cities()
const capital = list.find((c) => c.id === 'ottawa')
const sto = list.find((c) => c.id === 'gatineau')

test('both sides of the river share a basemap with combined coverage', () => {
  const areas = mapAreas([capital, sto])
  assert.equal(areas.size, 1)
  assert.deepEqual(areas.get(capital.map), capital.bbox)
})

test('weekly service and dated exceptions do not double count', () => {
  const week = serviceWindow('2026-12-13', 7)
  const service = { start_date: '20261213', end_date: '20261219', service_id: 'reg', monday: '1', tuesday: '1' }
  const changes = [
    { service_id: 'reg', exception_type: '2', date: '20261214' },
    { service_id: 'reg', exception_type: '1', date: '20261215' },
    { service_id: 'extra', exception_type: '1', date: '20261214' },
  ]
  assert.deepEqual(
    [...serviceCounts(week, [service], changes)],
    [
      ['extra', 1],
      ['reg', 1],
    ],
  )
})

test('calendar_dates alone defines service in a rolling feed', () => {
  const changes = ['20261217', '20261218', '20261220'].map((date) => ({ date, exception_type: '1', service_id: 'sto' }))
  assert.equal(serviceCounts(serviceWindow('2026-12-17', 2), [], changes).get('sto'), 2)
})

test('OPL escapes are decoded and identical route numbers stay separate', () => {
  const elements = [
    'n1 Tref=351,highway=bus_stop,name=Station%20%A x-75.7 y45.4',
    'n2 Tref=3010,highway=bus_stop x-75.71 y45.41',
    'r4 Tref=11,network=STO,route=bus,type=route Mn2@platform',
    'r5 Tref=Bus%20%11,network=OC%20%Transpo,route=bus,type=route Mn1@platform_entry_only,n1@stop',
    'r6 Tnetwork=STO,route_master=bus,ref=11,type=route_master Mr4@',
  ].map(parseObject)
  const a = new Map(),
    b = new Map()
  addMapped(a, capital, objects(elements))
  addMapped(b, sto, objects(elements))
  assert.equal(a.get('11').relations.length, 1)
  assert.deepEqual(
    a.get('11').relations[0].stops.map((s) => [s.ref, s.bay]),
    [['0351', 'A']],
  )
  assert.deepEqual(b.get('11').masters, [6])
  assert.equal(b.get('11').relations[0].id, 4)
})

test('missing ways are flagged and disconnected ways are drawn separately', () => {
  const elements = [
    'n1 T x1 y2',
    'n2 T x3 y4',
    'n3 T x5 y6',
    'n4 T x7 y8',
    'w1 T Nn1,n2',
    'w2 T Nn3,n4',
    'r3 Tref=1 Mw1@,w2@,w3@',
  ].map(parseObject)
  const rel = relationOf(elements.at(-1), objects(elements), sto)
  assert.equal(rel.paths.length, 2)
  assert.equal(rel.gaps.length, 1)
  assert.equal(rel.missing, 1)
})
