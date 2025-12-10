# The Architecture

This presentation is running entirely in **Bun**.

## Tech Stack
- React (Ink)
- TypeScript
- Asciinema

(Press Space to scroll down...)

## Why Terminal?
Because it's fast, efficient, and hacker-friendly.

## Features
- **Large ASCII headers** via ink-big-text
- **Smooth scrolling** with viewport masking
- **Video playback** with asciinema handoff
- **Keyboard navigation** with arrow keys

## The Supervisor Pattern
The key to reliability is clean handoffs:
1. React app exits completely
2. Supervisor takes control
3. asciinema gets full TTY access
4. React restarts where you left off
