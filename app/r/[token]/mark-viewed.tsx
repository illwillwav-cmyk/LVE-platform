'use client'

import { useEffect, useRef } from 'react'

// A view is a page actually opened in a browser: a link scanner that only fetches the HTML never runs this.
export function MarkViewed({ token }: { token: string }) {
  const posted = useRef(false)
  useEffect(() => {
    if (posted.current) return
    posted.current = true
    fetch(`/r/${encodeURIComponent(token)}/viewed`, { method: 'POST' }).catch(() => {})
  }, [token])
  return null
}
