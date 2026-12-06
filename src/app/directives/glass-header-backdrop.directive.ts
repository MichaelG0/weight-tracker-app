import { AfterViewInit, Directive, ElementRef, inject, NgZone, OnDestroy, Renderer2 } from '@angular/core';

@Directive({
  selector: 'ion-header[appGlassBackdrop]',
})
export class GlassHeaderBackdropDirective implements AfterViewInit, OnDestroy {
  private readonly layerHeightOffsets = [-6, -8, -10, -12];

  private backdropEl?: HTMLElement;
  private resizeObserver?: ResizeObserver;
  private lastHeight = -1;
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly renderer = inject(Renderer2);
  private readonly ngZone = inject(NgZone);

  ngAfterViewInit(): void {
    const host = this.hostRef.nativeElement;

    this.renderer.addClass(host, 'app-glass-header-host');
    this.renderer.setStyle(host, 'position', 'relative');
    this.renderer.setStyle(host, 'overflow', 'visible');

    const toolbar = host.querySelector('ion-toolbar') as HTMLElement | null;
    if (toolbar) {
      this.renderer.setStyle(toolbar, 'position', 'relative');
      this.renderer.setStyle(toolbar, 'z-index', '2');
    }

    this.mountLayers(host);
    this.observeSize(host, toolbar);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;

    if (this.backdropEl) {
      this.renderer.removeChild(this.hostRef.nativeElement, this.backdropEl);
      this.backdropEl = undefined;
    }
  }

  private mountLayers(host: HTMLElement): void {
    if (this.backdropEl) {
      return;
    }

    const backdrop = this.renderer.createElement('div') as HTMLElement;
    this.renderer.addClass(backdrop, 'app-glass-header-backdrop');
    this.renderer.setAttribute(backdrop, 'aria-hidden', 'true');

    // Each layer's height is derived in CSS from --glass-header-height, so a resize costs one style write.
    this.layerHeightOffsets.forEach(offset => {
      const layer = this.renderer.createElement('div') as HTMLElement;
      this.renderer.addClass(layer, 'app-glass-header-backdrop__layer');
      this.renderer.setStyle(layer, '--layer-offset', `${offset}px`);
      this.renderer.appendChild(backdrop, layer);
    });

    this.renderer.insertBefore(host, backdrop, host.firstChild);
    this.backdropEl = backdrop;
  }

  private observeSize(host: HTMLElement, toolbar: HTMLElement | null): void {
    // Measure right away so the first paint already has the real height.
    this.updateHeightVar();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    // Run outside Angular so resize callbacks don't trigger change detection.
    this.ngZone.runOutsideAngular(() => {
      this.resizeObserver = new ResizeObserver(() => this.updateHeightVar());
      this.resizeObserver.observe(host);
      if (toolbar) {
        this.resizeObserver.observe(toolbar);
      }
    });
  }

  private updateHeightVar(): void {
    const host = this.hostRef.nativeElement;
    const toolbar = host.querySelector('ion-toolbar') as HTMLElement | null;
    const height = toolbar?.offsetHeight || host.offsetHeight;

    // Ionic hides inactive tab pages with display:none, which reports a 0 height; ignore it.
    if (!height || !this.backdropEl) {
      return;
    }

    const baseHeight = Math.max(44, Math.round(height));
    if (baseHeight === this.lastHeight) {
      return;
    }

    this.lastHeight = baseHeight;
    this.renderer.setStyle(this.backdropEl, '--glass-header-height', `${baseHeight}px`);
  }
}
