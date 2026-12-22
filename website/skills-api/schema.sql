CREATE TABLE IF NOT EXISTS community_skills (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  app_name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'all',
  category TEXT NOT NULL DEFAULT 'productivity',
  description TEXT NOT NULL,
  instructions TEXT NOT NULL,
  shortcuts_json TEXT NOT NULL DEFAULT '[]',
  ui_hints_json TEXT NOT NULL DEFAULT '[]',
  author TEXT NOT NULL DEFAULT 'Community',
  version TEXT NOT NULL DEFAULT '1.0.0',
  downloads INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_community_skills_cat ON community_skills(category, downloads DESC);

INSERT OR IGNORE INTO community_skills (id, slug, name, app_name, platform, category, description, instructions, shortcuts_json, ui_hints_json, author, version, downloads, created_at, updated_at) VALUES
('hub-logic-pro', 'logic-pro-macos', 'Logic Pro Studio Control', 'Logic Pro', 'darwin', 'creative', 'Transport, mixer, automation, cycle looping, and bounce workflows for Logic Pro on macOS.', 'Focus Logic Pro first. Prefer native shortcuts (Space, R, C, X, A, Cmd+B) over pixel hunting. Use drag for faders and playhead scrubbing.', '[{"keys":"Space","action":"Play / Stop"},{"keys":"R","action":"Record"},{"keys":"C","action":"Cycle loop"},{"keys":"X","action":"Toggle Mixer"},{"keys":"Cmd+B","action":"Bounce audio"}]', '["Transport bar top-center","Track headers left","Mixer drawer bottom"]', 'Chute Team', '1.0.0', 142, 1766360000000, 1766360000000),
('hub-fcpx', 'final-cut-pro-macos', 'Final Cut Pro Editing', 'Final Cut Pro', 'darwin', 'creative', 'Magnetic timeline editing, blade cuts, markers, color board, and export workflows for FCPX.', 'Focus Final Cut Pro first. Use J/K/L for shuttle scrubbing, B for Blade, A for Select, M for Marker, and Cmd+E to export.', '[{"keys":"Space","action":"Play / Pause"},{"keys":"J / K / L","action":"Shuttle scrub"},{"keys":"Cmd+B","action":"Blade cut at playhead"},{"keys":"M","action":"Add marker"},{"keys":"Cmd+E","action":"Export master"}]', '["Browser top-left","Viewer top-center","Magnetic Timeline bottom"]', 'Chute Team', '1.0.0', 109, 1766360000000, 1766360000000),
('hub-browser-games', 'browser-game-controller', 'Browser & Simple Game Player', 'Chrome', 'all', 'game', 'Play simple browser games (2048, Snake, Wordle, platformers) with fast clicks and sustained key_hold moves.', 'Click center of the game canvas first to focus keyboard input. Use key_hold for movement (WASD / Arrow keys, 150-450ms) and set done: false to re-observe the board every turn.', '[{"keys":"Arrow Keys / WASD","action":"Directional movement"},{"keys":"Space","action":"Jump / Action"}]', '["Click canvas before sending keys","Re-observe board after each move"]', 'Chute Team', '1.0.0', 184, 1766360000000, 1766360000000),
('hub-web-doc', 'web-summarize-save-doc', 'Web Reader & Document Saver', 'Browser', 'all', 'productivity', 'Navigate to any website, extract visible facts or analytics, summarize, and save directly to Markdown/TXT.', 'Focus browser, open URL if needed, scroll if required, then emit save_document with clean Markdown and report the saved path in answer.', '[{"keys":"Ctrl+L / Cmd+L","action":"Focus URL bar"},{"keys":"PageDown","action":"Scroll page"}]', '["Uses save_document to write to Documents/Chute"]', 'Chute Team', '1.0.0', 238, 1766360000000, 1766360000000),
('hub-blender', 'blender-3d-viewport', 'Blender 3D Viewport & Render', 'Blender', 'all', 'creative', 'Viewport navigation, transform shortcuts (G/R/S), shading modes, and render triggers for Blender.', 'Focus Blender first. Ensure cursor is inside the 3D Viewport before sending G (Grab), R (Rotate), S (Scale), Tab (Edit Mode), or F12 (Render).', '[{"keys":"G / R / S","action":"Grab / Rotate / Scale"},{"keys":"Tab","action":"Toggle Object / Edit Mode"},{"keys":"Shift+A","action":"Add object menu"},{"keys":"F12","action":"Render image"}]', '["3D Viewport center","Outliner top-right","Properties bottom-right"]', 'Chute Team', '1.0.0', 76, 1766360000000, 1766360000000),
('hub-vscode', 'vscode-power-control', 'VS Code Command Palette Control', 'Code', 'all', 'dev', 'Fast keyboard-first navigation, terminal control, and git/search workflows inside Visual Studio Code.', 'Focus VS Code. Prefer Ctrl+Shift+P (Cmd+Shift+P on macOS) Command Palette and Ctrl+P Quick Open over clicking menus.', '[{"keys":"Ctrl+Shift+P","action":"Command Palette"},{"keys":"Ctrl+P","action":"Quick Open file"},{"keys":"Ctrl+`","action":"Toggle integrated terminal"}]', '["Command Palette is the fastest universal entry point"]', 'Chute Team', '1.0.0', 191, 1766360000000, 1766360000000);
