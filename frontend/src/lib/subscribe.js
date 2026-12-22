// ethers v6 subscribes and unsubscribes asynchronously. When off() is followed at once by on() for the
// same event, as React does when it re-runs an effect, on() can attach to the subscription that off()
// is deleting, and the events are then lost without an error. So all the calls go through one queue.
let queue = Promise.resolve()

function enqueue(operation) {
  queue = queue
    .then(operation)
    .catch(() => {})
    // A contract's off() finishes its work on the provider a few microtasks after it resolves.
    .then(() => new Promise((resolve) => setTimeout(resolve)))
}

/**
 * Calls `listener` on every `event` of `target` (a contract or a provider); `event` may be a list.
 * Returns the function that stops it, for a React effect to return.
 */
export function subscribe(target, event, listener) {
  const events = Array.isArray(event) ? event : [event]
  enqueue(() => Promise.all(events.map((e) => target.on(e, listener))))
  return () => enqueue(() => Promise.all(events.map((e) => target.off(e, listener))))
}
