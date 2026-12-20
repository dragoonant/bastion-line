// The looping battle film behind the Title (docs/title-video.md). Muted, decorative, never a pick target.
// The painted dawn underneath stays until the film is actually playing, so a missing file or a blocked
// autoplay still leaves a finished title. Reduced motion shows the still poster frame only.
import { useEffect, useRef, useState } from 'react'

const base = `${import.meta.env?.BASE_URL ?? '/'}video/`
export const TITLE_FILM = { webm: `${base}title-loop.webm`, mp4: `${base}title-loop.mp4`, poster: `${base}title-poster.webp` }

export function TitleFilm({ still }: { still: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [live, setLive] = useState(false)
  const [posterOk, setPosterOk] = useState(false)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (still) { v.pause(); return }
    // muted + playsInline is allowed to autoplay; if a browser still refuses, the dawn stays
    void v.play().catch(() => undefined)
  }, [still])
  useEffect(() => {
    const img = new Image()
    img.onload = () => setPosterOk(true)
    img.src = TITLE_FILM.poster
  }, [])
  const shown = still ? posterOk : live
  return (
    <div className={'film' + (shown ? ' on' : '')} data-testid="title-film" data-state={still ? (posterOk ? 'still' : 'none') : live ? 'playing' : 'waiting'} aria-hidden="true">
      {still ? (
        posterOk && <img src={TITLE_FILM.poster} alt="" draggable={false} />
      ) : (
        <video ref={ref} muted loop playsInline autoPlay preload="auto" poster={TITLE_FILM.poster} disablePictureInPicture
          onPlaying={() => setLive(true)} onError={() => setLive(false)}>
          <source src={TITLE_FILM.webm} type="video/webm" />
          <source src={TITLE_FILM.mp4} type="video/mp4" />
        </video>
      )}
      <i className="shade" />
    </div>
  )
}
