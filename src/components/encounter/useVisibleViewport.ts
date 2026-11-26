import { useEffect } from 'react';

/** visualViewport also follows keyboard resizing on browsers where dvh does not. */
export function useVisibleViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    const update = () => {
      // Pinch zoom should retain normal document magnification and panning.
      const height = viewport && viewport.scale === 1 ? viewport.height : window.innerHeight;
      const top = viewport && viewport.scale === 1 ? viewport.offsetTop : 0;
      document.documentElement.style.setProperty('--visible-viewport-height', `${height}px`);
      document.documentElement.style.setProperty('--visible-viewport-top', `${top}px`);
    };
    update();
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, []);
}
