import { hasActiveRun } from '../domain/preflight.js'

// tick 可由测试手动调用。只有显式 start 才安装定时器。
export function createSimulator(store) {
  let timer = null
  function tick(now = Date.now()) {
    const state = store.getState()
    for (const [id, job] of Object.entries(state.flashJobs)) {
      if (job?.status === 'flashing') store.dispatch({ type: 'ADVANCE_FLASH', robotId: id, jobId: job.id, now })
    }
    for (const [id, run] of Object.entries(state.runs)) {
      if (hasActiveRun(run) && ['running', 'return_running', 'return_done'].includes(run.status)) {
        store.dispatch({ type: 'ADVANCE_STAGE', robotId: id, runId: run.id, tripSeq: run.tripSeq, now })
      }
    }
  }
  return {
    tick,
    start(intervalMs = 1000) {
      if (timer === null) timer = setInterval(tick, intervalMs)
    },
    stop() {
      if (timer !== null) clearInterval(timer)
      timer = null
    }
  }
}
