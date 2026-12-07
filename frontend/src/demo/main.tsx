// Entry point of the playable demo page (demo.html): the recorded run, played on load.
import { createRoot } from 'react-dom/client'
import { DemoApp } from './DemoApp.tsx'
import { assertFixture } from './fixture.ts'
import fixture from './fixture.json'
import { PACE } from './pace.ts'

createRoot(document.getElementById('root')!).render(
  <DemoApp fixture={assertFixture(fixture)} pace={PACE} autoplay />,
)
