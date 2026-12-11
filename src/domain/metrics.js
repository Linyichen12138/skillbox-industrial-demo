const counters = {
  DELIVERY_CONFIRMED: 'boxesDelivered', RETURN_SUCCEEDED: 'returnSuccess', RETURN_FAILED: 'returnFaults',
  PHONE_SORTED: 'phonesSorted', TRAY_FED: 'traysFed', TEST_COMPLETED: 'testsCompleted', SCAN_PASSED: 'scansPassed'
}

export function computeMetrics(state) {
  const metrics = {
    boxesDelivered: 0, returnSuccess: 0, returnFaults: 0,
    phonesSorted: 0, traysFed: 0, testsCompleted: 0, scansPassed: 0, avgCycleSec: 0
  }
  const seen = new Set()
  let cycleCount = 0
  let cycleTotal = 0
  for (const event of state.events) {
    if (!Object.hasOwn(counters, event.type)) continue
    const key = JSON.stringify([event.type, event.runId, event.tripSeq])
    if (seen.has(key)) continue
    seen.add(key)
    metrics[counters[event.type]]++
    if (event.type === 'DELIVERY_CONFIRMED' && Number.isFinite(event.cycleSec) && event.cycleSec >= 0) {
      cycleTotal += event.cycleSec
      cycleCount++
    }
  }
  metrics.avgCycleSec = cycleCount ? Math.round(cycleTotal / cycleCount * 10) / 10 : 0
  return metrics
}
