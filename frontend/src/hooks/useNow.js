import { useEffect, useState } from 'react'

/** Ora curentă (ms), actualizată la fiecare `intervalMs`. Pentru numărători inverse. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
