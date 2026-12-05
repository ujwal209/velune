export function LoadingScreen({ message = 'Loading Velune', inline = false }: { message?: string; inline?: boolean } = {}) {
  return <div className={inline ? 'velune-loading velune-loading-inline' : 'velune-loading velune-loading-screen'} role="status" aria-live="polite">
    <div className="velune-loading-brand" aria-hidden="true">
      <span className="velune-loading-mark"><img src="/velune.svg" alt="" width={54} height={54} /></span>
      <span className="velune-loading-wordmark">velune<span>.</span></span>
    </div>
    <span className="velune-loading-track" aria-hidden="true"><span /></span>
    <p>{message}</p>
  </div>
}

export function AdminLoadingScreen() {
  return <LoadingScreen message="Loading Velune admin" />
}
