import React, { useState, useEffect } from 'react';
import { render, Box, Text, useInput, useApp, useStdin } from 'ink';
import Markdown from 'ink-markdown';
import BigText from 'ink-big-text';
import Gradient from 'ink-gradient';
import { globSync } from 'glob';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'bun';

// --- Configuration ---
const SLIDES_DIR = './slides';

// --- Types ---
type Slide =
  | { type: 'markdown'; content: string; title: string; filename: string }
  | { type: 'cast'; path: string; title: string; filename: string };

type AppAction =
  | { type: 'quit' }
  | { type: 'play'; path: string; slideIndex: number }
  | { type: 'next'; slideIndex: number }; // Used internally if needed

// --- Helper: Load Slides ---
const loadSlides = (): Slide[] => {
  if (!fs.existsSync(SLIDES_DIR)) {
    fs.mkdirSync(SLIDES_DIR);
    fs.writeFileSync(path.join(SLIDES_DIR, '01_intro.md'), '# Welcome\n\nPress Space to scroll.');
  }

  return globSync(`${SLIDES_DIR}/*.{md,cast}`).sort().map((filePath) => {
    const ext = path.extname(filePath);
    const filename = path.basename(filePath);
    // Cleanup title: "01_Intro.md" -> "Intro"
    const title = filename.replace(ext, '').replace(/^\d+[_-]/, '').replace(/[_-]/g, ' ');

    if (ext === '.cast') {
      return { type: 'cast', path: filePath, title, filename };
    }
    return { type: 'markdown', content: fs.readFileSync(filePath, 'utf-8'), title, filename };
  });
};

// --- Component: Scrollable Markdown ---
const MarkdownSlide = ({ slide, isActive }: { slide: Slide & { type: 'markdown' }; isActive: boolean }) => {
  const [scrollY, setScrollY] = useState(0);
  const { stdout } = useStdin();
  const viewportHeight = ((stdout as any)?.rows || 24) - 8; // Reserve space for header/footer

  useInput((input, key) => {
    if (!isActive) return;
    if (key.upArrow) setScrollY(y => Math.max(0, y - 1));
    if (key.downArrow) setScrollY(y => y + 1);
    if (input === ' ') setScrollY(y => y + 5); // Page down
  });

  // Reset scroll on slide change
  useEffect(() => setScrollY(0), [slide]);

  // Hack: Extract the first # Header to display as BigText
  const lines = slide.content.split('\n');
  const bigHeader = lines.find(l => l.startsWith('# '))?.replace('# ', '') || slide.title;

  return (
    <Box flexDirection="column" paddingX={2}>
      <Box flexDirection="column" alignItems="center" marginBottom={1}>
        <Gradient name="cristal">
          <BigText text={bigHeader} font="tiny" />
        </Gradient>
      </Box>

      {/* Viewport: Mask overflow to simulate scrolling */}
      <Box height={viewportHeight} overflow="hidden" borderStyle="round" borderColor="gray" paddingX={1}>
        <Box flexDirection="column" marginTop={-scrollY}>
          <Markdown>{slide.content}</Markdown>
        </Box>
      </Box>

      <Box marginTop={1} justifyContent="center">
        <Text dimColor>{scrollY > 0 ? '⬆ ' : '  '} Scroll: {scrollY} { ' ⬇'}</Text>
      </Box>
    </Box>
  );
};

// --- Component: Cast Placeholder ---
const CastSlide = ({ slide, isActive, onPlay }: { slide: Slide & { type: 'cast' }; isActive: boolean; onPlay: () => void }) => {
  useInput((input, key) => {
    if (!isActive) return;
    if (input === ' ' || key.return) onPlay();
  });

  return (
    <Box flexDirection="column" alignItems="center" justifyContent="center" height="100%" borderStyle="double" borderColor="magenta">
      <Gradient name="morning">
        <BigText text="DEMO" font="block" />
      </Gradient>
      <Text bold color="magenta">{slide.title}</Text>
      <Box marginTop={2} padding={1} borderStyle="single" borderColor="green">
        <Text>PRESS [SPACE] TO PLAY RECORDING</Text>
      </Box>
    </Box>
  );
};

// --- React App (The UI) ---
const App = ({ slides, initialIndex, onExit }: { slides: Slide[], initialIndex: number, onExit: (a: AppAction) => void }) => {
  const { exit } = useApp();
  const [index, setIndex] = useState(initialIndex);
  const currentSlide = slides[index];

  useInput((input, key) => {
    if (key.escape || input === 'q') {
      onExit({ type: 'quit' });
      exit();
    }
    if (key.leftArrow) setIndex(i => Math.max(0, i - 1));
    if (key.rightArrow) setIndex(i => Math.min(slides.length - 1, i + 1));
  });

  const handlePlay = () => {
    if (currentSlide.type === 'cast') {
      onExit({ type: 'play', path: currentSlide.path, slideIndex: index });
      exit(); // Quit React so Asciinema can take over
    }
  };

  return (
    <Box flexDirection="column" height="100%">
      <Box justifyContent="space-between" paddingX={2} borderStyle="single" borderColor="blue">
        <Text color="blue">Microsoft Demo</Text>
        <Text>Slide {index + 1}/{slides.length}</Text>
      </Box>

      <Box flexGrow={1}>
        {currentSlide.type === 'markdown' ? (
          <MarkdownSlide slide={currentSlide} isActive={true} />
        ) : (
          <CastSlide slide={currentSlide} isActive={true} onPlay={handlePlay} />
        )}
      </Box>

      <Box paddingX={2} borderStyle="single" borderColor="gray">
        <Text dimColor>←/→ Nav | Space: Scroll/Play | q: Quit</Text>
      </Box>
    </Box>
  );
};

// --- Supervisor (The Main Loop) ---
async function main() {
  const slides = loadSlides();
  let currentIndex = 0;
  let running = true;

  while (running) {
    console.clear();

    // 1. Run the React App and wait for it to exit with an action
    const action = await new Promise<AppAction>((resolve) => {
      const instance = render(
        <App
          slides={slides}
          initialIndex={currentIndex}
          onExit={resolve}
        />
      );
      // Fallback if the app exits without calling onExit (e.g. Ctrl+C)
      instance.waitUntilExit().then(() => resolve({ type: 'quit' }));
    });

    // 2. Handle the Action
    if (action.type === 'quit') {
      running = false;
      console.clear();
    }
    else if (action.type === 'play') {
      // Clean up the terminal before starting asciinema
      console.clear();

      try {
        // Run asciinema natively with full TTY control
        // -i 2 limits idle pauses to 2 seconds
        spawnSync(['asciinema', 'play', '-i', '2', action.path], {
          stdio: 'inherit',
        });
      } catch (e) {
        console.error("Error playing cast. Is 'asciinema' installed?");
      }

      // Preserve state: ensure we come back to the same slide
      currentIndex = action.slideIndex;

      // Small pause so the user can see the demo ended
      console.log('\n\x1b[32m(Demo finished. Press ENTER to return to slides...)\x1b[0m');
      const buf = new Uint8Array(10);
      fs.readSync(process.stdin.fd, buf);
    }
  }
}

main();
