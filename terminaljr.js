  "use strict";

  const canvas = document.getElementById("terminaljr");
  const ctx = canvas.getContext("2d");
  const input = document.getElementById("terminaljr-input");

  const FONT = '14px "Roboto Mono", "Courier New", monospace';
  const LINE_HEIGHT = 21;

  let lines = [];
  let history = [];
  let historyIndex = 0;
  let command = "";
  let cursor = 0;
  let scroll = 0;
  let busy = false;

  let drives = new Map();
  let currentDrive = "C:";
  let currentPath = [];

  const filesystem = {
    "C:": {
      name: "TerminalJr System",
      root: {
        "system": {
          "readme.txt": "Welcome to TerminalJr.\nThis is the system drive.",
          "sniff.txt": "august 12 2036"
        },
        "home": {},
        "downloads": {},
        "documents": {},
        "hello.txt": "Bee co."
      }
    }
  };

  drives.set("C:", filesystem["C:"]);

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    canvas.style.width = innerWidth + "px";
    canvas.style.height = innerHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }

  function print(value = "") {
    String(value).split("\n").forEach(line => {
      lines.push(line);
    });

    if (lines.length > 3000) {
      lines = lines.slice(-3000);
    }

    scroll = 0;
    render();
  }

  function wrap(text, maxWidth) {
    const result = [];
    const words = String(text).split(" ");
    let line = "";

    for (const word of words) {
      const test = line ? line + " " + word : word;

      if (ctx.measureText(test).width > maxWidth && line) {
        result.push(line);
        line = word;
      } else {
        line = test;
      }
    }

    result.push(line);
    return result;
  }
function syncInput() {
    input.value = command;
    input.setSelectionRange(cursor, cursor);
}
  function render() {
    const width = innerWidth;
    const height = innerHeight;

    ctx.clearRect(0, 0, width, height);

    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "#1b252e");
    gradient.addColorStop(0.45, "#111820");
    gradient.addColorStop(1, "#090d12");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    ctx.font = FONT;
    ctx.textBaseline = "top";

    const margin = 20;
    const availableWidth = width - margin * 2;
    const maxLines = Math.floor((height - 75) / LINE_HEIGHT);

    let displayLines = [];

    for (const line of lines) {
      displayLines.push(...wrap(line, availableWidth));
    }

    const prompt = getPrompt() + command;
    const visibleLines = displayLines.slice(
      Math.max(0, displayLines.length - maxLines - scroll),
      Math.max(0, displayLines.length - scroll)
    );

    let y = 22;

    for (const line of visibleLines) {
      ctx.fillStyle = "#c5d0d9";
      ctx.fillText(line, margin, y);
      y += LINE_HEIGHT;
    }

    if (scroll === 0) {
      y = Math.min(y, height - 45);

      ctx.fillStyle = "#33b5e5";
      ctx.fillText(getPrompt(), margin, y);

      const promptWidth = ctx.measureText(getPrompt()).width;

      ctx.fillStyle = "#ffffff";
      ctx.fillText(command, margin + promptWidth, y);

      const beforeCursor = command.slice(0, cursor);
      const cursorX = margin + promptWidth + ctx.measureText(beforeCursor).width;

      ctx.fillStyle = "#33b5e5";
      ctx.fillRect(cursorX, y + 2, 2, 17);
    }

    ctx.fillStyle = "#26343f";
    ctx.fillRect(0, height - 1, width, 1);
  }

  function getPrompt() {
    return currentDrive + (
      currentPath.length ? "/" + currentPath.join("/") : "/"
    ) + " ";
  }

  function resolvePath(path) {
    let drive = currentDrive;
    let parts = [...currentPath];

    if (!path) return { drive, parts };

    path = path.replace(/\\/g, "/");

    const driveMatch = path.match(/^([A-Za-z]:)(?:\/|$)/);

    if (driveMatch) {
      drive = driveMatch[1].toUpperCase();
      parts = [];
      path = path.slice(driveMatch[0].length);
    } else if (path.startsWith("/")) {
      parts = [];
      path = path.replace(/^\/+/, "");
    }

    path.split("/").filter(Boolean).forEach(part => {
      if (part === ".") return;
      if (part === "..") parts.pop();
      else parts.push(part);
    });

    return { drive, parts };
  }

  function getNode(location) {
    const drive = drives.get(location.drive);
    if (!drive) return null;

    let node = drive.root;

    for (const part of location.parts) {
      if (!node || typeof node !== "object" ||
          !Object.prototype.hasOwnProperty.call(node, part)) {
        return null;
      }

      node = node[part];
    }

    return node;
  }

  function getParent(location) {
    const parts = location.parts.slice();
    const name = parts.pop();

    return {
      parent: getNode({ drive: location.drive, parts }),
      name
    };
  }

  function formatSize(size) {
    if (size < 1024) return size + " B";
    if (size < 1048576) return (size / 1024).toFixed(1) + " KB";
    return (size / 1048576).toFixed(1) + " MB";
  }

  function tokenize(text) {
    const matches = text.match(/"[^"]*"|'[^']*'|\S+/g) || [];

    return matches.map(item => {
      if (
        (item.startsWith('"') && item.endsWith('"')) ||
        (item.startsWith("'") && item.endsWith("'"))
      ) {
        return item.slice(1, -1);
      }

      return item;
    });
  }

  function requirePath(path) {
    const location = resolvePath(path);
    const node = getNode(location);

    if (node === null) {
      throw new Error("Path not found: " + path);
    }

    return { location, node };
  }

  function requireDirectory(path) {
    const result = requirePath(path);

    if (typeof result.node !== "object") {
      throw new Error("Not a directory.");
    }

    return result;
  }

  function requireDrive(drive) {
    drive = drive.toUpperCase();

    if (!drives.has(drive)) {
      throw new Error("Drive not found: " + drive);
    }

    return drive;
  }

  function listDirectory(node) {
    const names = Object.keys(node);

    if (!names.length) {
      print("Directory is empty.");
      return;
    }

    print("Name                         Type       Size");
    print("-----------------------------------------------");

    names.forEach(name => {
      const item = node[name];
      const directory = typeof item === "object";
      const size = directory ? "-" : formatSize(
        new TextEncoder().encode(String(item)).length
      );

      print(
        name.padEnd(29).slice(0, 29) +
        (directory ? "DIR       " : "FILE      ") +
        size
      );
    });

    print(names.length + " item(s)");
  }

  async function importZip(file) {
    if (!window.JSZip) {
      print("ERROR: JSZip is unavailable.");
      return;
    }

    if (!file.name.toLowerCase().endsWith(".zip")) {
      print("ERROR: Only ZIP files are supported.");
      return;
    }

    print("Importing " + file.name + "...");
    busy = true;
    render();

    try {
      const zip = await JSZip.loadAsync(file);
      const root = {};
      let count = 0;

      for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;

        const parts = name.replace(/\\/g, "/")
          .split("/")
          .filter(Boolean);

        if (!parts.length) continue;

        let node = root;

        for (let i = 0; i < parts.length - 1; i++) {
          const part = parts[i];

          if (
            !node[part] ||
            typeof node[part] !== "object"
          ) {
            node[part] = {};
          }

          node = node[part];
        }

        const filename = parts[parts.length - 1];

        node[filename] = await entry.async("string");
        count++;
      }

      let drive = "";
      for (let i = 1; i < 27; i++) {
        const candidate = String.fromCharCode(64 + i) + ":";

        if (!drives.has(candidate)) {
          drive = candidate;
          break;
        }
      }

      if (!drive) {
        print("ERROR: No free drive letters available.");
        busy = false;
        return;
      }

      drives.set(drive, {
        name: file.name,
        root
      });

      print("Successfully imported " + file.name);
      print("Mounted as " + drive);
      print(count + " file(s) imported.");
      print("Use " + drive + " to access the drive.");
    } catch (error) {
      print("ZIP ERROR: " + error.message);
    }

    busy = false;
    render();
  }

  async function execute(raw) {
    const args = tokenize(raw);
    const cmd = (args.shift() || "").toLowerCase();

    if (!cmd) return;

    try {
      switch (cmd) {
        case "help":
          print("TerminalJr command list:");
          print("");
          print("help                 Show this help");
          print("clear                Clear terminal");
          print("echo [text]          Print text");
          print("date                 Show date");
          print("time                 Show time");
          print("whoami               Show current user");
          print("pwd                  Show current directory");
          print("ls [path]            List directory");
          print("dir [path]           List directory");
          print("cd [path]            Change directory");
          print("cat [file]           Display file");
          print("read [file]          Display file");
          print("write [file] [text]  Write a file");
          print("touch [file]         Create empty file");
          print("mkdir [directory]    Create directory");
          print("rm [path]            Delete file or directory");
          print("drives               List mounted drives");
          print("mount [drive]        Switch drive");
          print("unmount [drive]      Unmount drive");
          print("import [file.zip]    Import ZIP drive");
          print("history              Command history");
          print("pingas               PingasGPT status");
          print("ask                  ask PingasGPT");
          print("reboot               Restart terminal");
          print("");
          print("ZIP files can also be dragged onto the terminal.");
          break;

        case "clear":
        case "cls":
          lines = [];
          break;

        case "echo":
          print(args.join(" "));
          break;

        case "date":
          print(new Date().toDateString());
          break;

        case "time":
          print(new Date().toLocaleTimeString());
          break;

        case "whoami":
          print("terminaljr-user");
          break;
        case "pwd":
          print(getPrompt().replace(currentDrive, "").trim());
          break;
case "ask": {
    const question = raw.slice(raw.indexOf(" ") + 1).trim();

    if (!question) {
        print("Usage: ask [question]");
        break;
    }

    if (!window.PingasGPT || typeof window.PingasGPT.ask !== "function") {
        print("ERROR: PingasGPT is unavailable.");
        break;
    }

    print(await window.PingasGPT.ask(question));
    break;
}
        case "ls":
        case "dir": {
          const result = requireDirectory(args[0] || ".");
          listDirectory(result.node);
          break;
        }

        case "cd": {
          if (!args[0]) {
            currentPath = [];
            break;
          }

          if (/^[A-Za-z]:$/.test(args[0])) {
            currentDrive = requireDrive(args[0]);
            currentPath = [];
            break;
          }

          const location = resolvePath(args[0]);
          const node = getNode(location);

          if (node === null) throw new Error("Directory not found.");
          if (typeof node !== "object") throw new Error("Not a directory.");

          requireDrive(location.drive);
          currentDrive = location.drive;
          currentPath = location.parts;
          break;
        }

        case "cat":
        case "read": {
          if (!args[0]) throw new Error("Usage: cat [file]");

          const result = requirePath(args[0]);

          if (typeof result.node === "object") {
            throw new Error("Cannot read a directory.");
          }

          print(result.node);
          break;
        }

        case "write": {
          if (args.length < 2) {
            throw new Error('Usage: write "filename" "text"');
          }

          const location = resolvePath(args.shift());
          const { parent, name } = getParent(location);

          if (!parent || typeof parent !== "object") {
            throw new Error("Parent directory not found.");
          }

          if (
            Object.prototype.hasOwnProperty.call(parent, name) &&
            typeof parent[name] === "object"
          ) {
            throw new Error("Cannot overwrite a directory.");
          }

          if (drives.get(location.drive).readonly) {
            throw new Error("Drive is read-only.");
          }

          parent[name] = args.join(" ");
          print("File written: " + name);
          break;
        }

        case "touch": {
          if (!args[0]) throw new Error("Usage: touch [file]");

          const location = resolvePath(args[0]);
          const { parent, name } = getParent(location);

          if (!parent || typeof parent !== "object") {
            throw new Error("Parent directory not found.");
          }

          if (drives.get(location.drive).readonly) {
            throw new Error("Drive is read-only.");
          }

          if (!(name in parent)) parent[name] = "";
          print("Created: " + name);
          break;
        }

        case "mkdir": {
          if (!args[0]) throw new Error("Usage: mkdir [directory]");

          const location = resolvePath(args[0]);
          const { parent, name } = getParent(location);

          if (!parent || typeof parent !== "object") {
            throw new Error("Parent directory not found.");
          }

          if (name in parent) throw new Error("Already exists.");
          if (drives.get(location.drive).readonly) {
            throw new Error("Drive is read-only.");
          }

          parent[name] = {};
          print("Directory created: " + name);
          break;
        }

        case "rm": {
          if (!args[0]) throw new Error("Usage: rm [path]");

          const location = resolvePath(args[0]);
          const { parent, name } = getParent(location);

          if (!parent || !(name in parent)) {
            throw new Error("File not found.");
          }

          if (drives.get(location.drive).readonly) {
            throw new Error("Drive is read-only.");
          }

          delete parent[name];
          print("Deleted: " + name);
          break;
        }

        case "drives":
          print("Mounted drives:");
          for (const [letter, drive] of drives) {
            print(letter + "  " + drive.name +
              (drive.readonly ? " [READ ONLY]" : ""));
          }
          break;

        case "mount": {
          if (!args[0]) {
            print("Usage: mount [drive]");
            break;
          }

          currentDrive = requireDrive(args[0]);
          currentPath = [];
          print("Switched to " + currentDrive);
          break;
        }

        case "unmount": {
          if (!args[0]) throw new Error("Usage: unmount [drive]");

          const drive = args[0].toUpperCase();

          if (drive === "C:") {
            throw new Error("Cannot unmount system drive.");
          }

          if (!drives.has(drive)) throw new Error("Drive not found.");

          drives.delete(drive);

          if (currentDrive === drive) {
            currentDrive = "C:";
            currentPath = [];
          }

          print("Drive " + drive + " unmounted.");
          break;
        }

        case "import":
          if (!args[0]) {
            print("Usage: import [filename.zip]");
            print("Alternatively, drag a ZIP file into the terminal.");
          } else {
            print("Select the ZIP file using the file picker.");
            const picker = document.createElement("input");
            picker.type = "file";
            picker.accept = ".zip,application/zip";
            picker.onchange = () => {
              if (picker.files[0]) importZip(picker.files[0]);
            };
            picker.click();
          }
          break;

        case "history":
          history.forEach((item, i) => print((i + 1) + "  " + item));
          break;

        case "pingas":
          if (window.PingasGPT) {
            print("PingasGPT is available.");
          } else {
            print("PingasGPT is not currently loaded.");
          }
          break;

        case "reboot":
          lines = [];
          currentDrive = "C:";
          currentPath = [];
          print("TerminalJr restarting...");
          print("");
          print("Welcome to TerminalJr. Type 'help' for a list of commands.");
          break;

        default:
          print("Unknown command: " + cmd);
          print("Type 'help' for available commands.");
      }
    } catch (error) {
      print("ERROR: " + error.message);
    }
  }

function submit() {
    if (busy) return;

    const value = command.trim();

    if (!value) {
        command = "";
        cursor = 0;
        input.value = "";
        render();
        return;
    }

    print(getPrompt() + command);
    history.push(value);
    historyIndex = history.length;

    command = "";
    cursor = 0;
    input.value = "";
    scroll = 0;
    syncInput();
    render();
    execute(value);
}

  function focus() {
    input.focus({ preventScroll: true });
  }

  function updateInput() {
    input.value = command;
    input.setSelectionRange(cursor, cursor);
}

input.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        submit();
        updateInput();
        return;
    }

    if (event.key === "Backspace") {
        event.preventDefault();

        if (cursor > 0) {
            command =
                command.slice(0, cursor - 1) +
                command.slice(cursor);

            cursor--;
        }
    } else if (event.key === "Delete") {
        event.preventDefault();

        if (cursor < command.length) {
            command =
                command.slice(0, cursor) +
                command.slice(cursor + 1);
        }
    } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        cursor = Math.max(0, cursor - 1);
    } else if (event.key === "ArrowRight") {
        event.preventDefault();
        cursor = Math.min(command.length, cursor + 1);
    } else if (event.key === "Home") {
        event.preventDefault();
        cursor = 0;
    } else if (event.key === "End") {
        event.preventDefault();
        cursor = command.length;
    } else if (event.key === "ArrowUp") {
        event.preventDefault();

        if (historyIndex > 0) {
            historyIndex--;
            command = history[historyIndex];
            cursor = command.length;
        }
    } else if (event.key === "ArrowDown") {
        event.preventDefault();

        if (historyIndex < history.length - 1) {
            historyIndex++;
            command = history[historyIndex];
        } else {
            historyIndex = history.length;
            command = "";
        }

        cursor = command.length;
    } else if (event.key === "Tab") {
        event.preventDefault();

        const partial = command.slice(0, cursor).split(/\s+/).pop();
        const result = getNode(resolvePath("."));

        if (result && typeof result === "object") {
            const matches = Object.keys(result).filter(name =>
                name.toLowerCase().startsWith(partial.toLowerCase())
            );

            if (matches.length === 1) {
                const start = cursor - partial.length;

                command =
                    command.slice(0, start) +
                    matches[0] +
                    command.slice(cursor);

                cursor = start + matches[0].length;
            }
        }
    } else if (event.key === "PageUp") {
        event.preventDefault();
        scroll = Math.min(scroll + 10, lines.length);
    } else if (event.key === "PageDown") {
        event.preventDefault();
        scroll = Math.max(0, scroll - 10);
    } else if (event.ctrlKey && event.key.toLowerCase() === "c") {
        event.preventDefault();
        command = "";
        cursor = 0;
    } else {
        return;
    }

    updateInput();
    render();
});

input.addEventListener("input", function () {
    command = input.value;
    cursor = input.selectionStart ?? command.length;
    render();
});
  canvas.addEventListener("click", focus);

  window.addEventListener("keydown", function (event) {
    if (event.target === input) return;

    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      scroll = event.key === "PageUp"
        ? Math.min(scroll + 10, lines.length)
        : Math.max(0, scroll - 10);
      render();
      return;
    }

    focus();
  });

  ["dragenter", "dragover"].forEach(type => {
    canvas.addEventListener(type, event => {
      event.preventDefault();
      canvas.style.outline = "2px solid #33b5e5";
    });
  });

  ["dragleave", "drop"].forEach(type => {
    canvas.addEventListener(type, event => {
      event.preventDefault();
      canvas.style.outline = "none";
    });
  });

  canvas.addEventListener("drop", event => {
    const files = Array.from(event.dataTransfer.files);

    files.forEach(importZip);
  });

  window.addEventListener("resize", resize);

  resize();

  print("Welcome to TerminalJr. Type 'help' for a list of commands.");
  print("");

  focus();

  window.TerminalJr = {
    print,
    clear() {
      lines = [];
      render();
    },
    drives,
    importZip,
    execute
  };
