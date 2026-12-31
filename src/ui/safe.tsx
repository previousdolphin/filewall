import { Component, type ReactNode } from "react";

/** A mistake in one part of the window stays there. Somebody may be in the middle of a sentence in another one. */
export class Safe extends Component<{ what: string; children: ReactNode; close?: () => void }, { wrong: boolean }> {
  override state = { wrong: false };
  static getDerivedStateFromError(): { wrong: boolean } { return { wrong: true }; }
  override componentDidCatch(e: unknown): void { console.error(`${this.props.what}:`, e); }
  override render(): ReactNode {
    if (!this.state.wrong) return this.props.children;
    return <div className="broke" role="alert" data-ui><span>{this.props.what} stopped because of a mistake in FileWall. Your files and what you were writing are untouched.</span><button type="button" onClick={() => { this.props.close?.(); this.setState({ wrong: false }); }}>Try again</button></div>;
  }
}
