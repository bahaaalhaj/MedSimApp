import { Component, type ReactNode } from 'react';

/** Isolate rendering failures to results. Encounter and transcript stay mounted. */
export class ResultsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert">
      <p>Results could not be displayed. Your encounter and conversation are preserved.</p>
      <button type="button" onClick={() => this.setState({ failed: false })}>Retry displaying results</button>
      <p>If this continues, use another encounter section and report the problem.</p>
    </div>;
  }
}
