    "use strict";

    const canvas = document.getElementById("terminaljr");
    const ctx = canvas.getContext("2d");
    const input = document.getElementById("terminaljr-input");

    const FONT = '14px "Roboto Mono", "Courier New", monospace';
    const LINE_HEIGHT = 21;

    const DB_NAME = "TerminalJr";
    const DB_VERSION = 1;
    const DB_STORE = "filesystem";

    let database = null;
    let initialized = false;

    let lines = [];
    let history = [];
    let historyIndex = 0;
    let command = "";
    let cursor = 0;
    let scroll = 0;
    let busy = true;

    let drives = new Map();
    let currentDrive = "C:";
    let currentPath = [];

    const filesystem = {
        "C:": {
            name: "TerminalJr System",
            root: {
                system: {
                    "readme.txt": "Welcome to TerminalJr.\nThis is the system drive.",
                    "sniff.txt": "august 12 2036"
                },
                home: {},
                downloads: {},
                documents: {},
                "hello.txt": "Bee co."
            }
        }
    };

    drives.set("C:", filesystem["C:"]);

    function openDatabase() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = () => {
                const db = request.result;

                if (!db.objectStoreNames.contains(DB_STORE)) {
                    db.createObjectStore(DB_STORE);
                }
            };

            request.onsuccess = () => {
                database = request.result;

                database.onversionchange = () => {
                    database.close();
                    database = null;
                };

                resolve(database);
            };

            request.onerror = () => reject(request.error);

            request.onblocked = () => {
                reject(new Error("Database upgrade is blocked."));
            };
        });
    }

    function saveFilesystem() {
        return new Promise((resolve, reject) => {
            if (!database) {
                reject(new Error("Database is not initialized."));
                return;
            }

            let transaction;

            try {
                transaction = database.transaction(
                    DB_STORE,
                    "readwrite"
                );

                transaction.objectStore(DB_STORE).put({
                    drives: Array.from(drives.entries()),
                    currentDrive,
                    currentPath: [...currentPath]
                }, "state");
            } catch (error) {
                reject(error);
                return;
            }

            transaction.oncomplete = () => resolve();

            transaction.onerror = () => {
                reject(transaction.error || new Error("Database save failed."));
            };

            transaction.onabort = () => {
                reject(transaction.error || new Error("Database save aborted."));
            };
        });
    }

    function loadFilesystem() {
        return new Promise((resolve, reject) => {
            const transaction = database.transaction(
                DB_STORE,
                "readonly"
            );

            const request = transaction
                .objectStore(DB_STORE)
                .get("state");

            request.onsuccess = () => {
                const state = request.result;

                if (state && Array.isArray(state.drives)) {
                    drives.clear();

                    for (const entry of state.drives) {
                        if (
                            Array.isArray(entry) &&
                            entry.length === 2 &&
                            entry[1] &&
                            typeof entry[1].root === "object"
                        ) {
                            drives.set(entry[0], entry[1]);
                        }
                    }

                    if (!drives.has("C:")) {
                        drives.set("C:", filesystem["C:"]);
                    }

                    currentDrive = drives.has(state.currentDrive)
                        ? state.currentDrive
                        : "C:";

                    currentPath = Array.isArray(state.currentPath)
                        ? state.currentPath
                        : [];

                    while (
                        currentPath.length &&
                        getNode({
                            drive: currentDrive,
                            parts: currentPath
                        }) === null
                    ) {
                        currentPath.pop();
                    }

                    resolve(true);
                } else {
                    resolve(false);
                }
            };

            request.onerror = () => reject(request.error);
        });
    }

    async function initializeDatabase() {
        try {
            await openDatabase();

            const loaded = await loadFilesystem();

            if (!loaded) {
                await saveFilesystem();
            }

            initialized = true;
            print("Welcome to TerminalJr. Type 'help' for a list of commands.");
            print("");
            print("Filesystem loaded successfully.");
        } catch (error) {
            print("STORAGE ERROR: " + error.message);
            print("Using temporary filesystem.");
            initialized = true;
        }

        busy = false;
        render();
        focus();
    }

    function isDirectory(node) {
        return node !== null &&
            typeof node === "object" &&
            !(typeof Blob !== "undefined" && node instanceof Blob);
    }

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

    function syncInput() {
        input.value = command;
        input.setSelectionRange(cursor, cursor);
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

    function render() {
        const width = innerWidth;
        const height = innerHeight;

        ctx.clearRect(0, 0, width, height);

        

        ctx.font = FONT;
        ctx.textBaseline = "top";

        const margin = 20;
        const availableWidth = width - margin * 2;
        const maxLines = Math.floor((height - 75) / LINE_HEIGHT);

        let displayLines = [];

        for (const line of lines) {
            displayLines.push(...wrap(line, availableWidth));
        }

        const visibleLines = displayLines.slice(
            Math.max(0, displayLines.length - maxLines - scroll),
            Math.max(0, displayLines.length - scroll)
        );

        let y = 22;

        for (const line of visibleLines) {
            ctx.fillStyle = "#FFFFFF";
            ctx.fillText(line, margin, y);
            y += LINE_HEIGHT;
        }

        if (scroll === 0) {
            y = Math.min(y, height - 45);

            const prompt = getPrompt();

            ctx.fillStyle = "#33b5e5";
            ctx.fillText(prompt, margin, y);

            const promptWidth = ctx.measureText(prompt).width;

            ctx.fillStyle = "#ffffff";
            ctx.fillText(command, margin + promptWidth, y);

            const beforeCursor = command.slice(0, cursor);
            const cursorX = margin + promptWidth +
                ctx.measureText(beforeCursor).width;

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
            if (
                !isDirectory(node) ||
                !Object.prototype.hasOwnProperty.call(node, part)
            ) {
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
            parent: getNode({
                drive: location.drive,
                parts
            }),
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

        if (!isDirectory(result.node)) {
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
            const directory = isDirectory(item);

            const size = directory
                ? "-"
                : item instanceof Blob
                    ? formatSize(item.size)
                    : formatSize(new TextEncoder().encode(String(item)).length);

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

        if (busy) return;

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

                    if (!isDirectory(node[part])) {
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
                return;
            }

            drives.set(drive, {
                name: file.name,
                root
            });

            await saveFilesystem();

            print("Successfully imported " + file.name);
            print("Mounted as " + drive);
            print(count + " file(s) imported.");
            print("Use " + drive + " to access the drive.");

        } catch (error) {
            print("ZIP ERROR: " + error.message);
        } finally {
            busy = false;
            render();
            focus();
        }
    }

    async function runBatch(path, depth = 0) {
        if (depth > 10) {
            print("BATCH ERROR: Maximum batch nesting exceeded.");
            return;
        }

        const result = requirePath(path);

        if (typeof result.node !== "string") {
            throw new Error("Batch file must be a text file.");
        }

        const previousDrive = currentDrive;
        const previousPath = [...currentPath];

        const commands = result.node.split(/\r?\n/);

        try {
            for (let line of commands) {
                line = line.trim();

                if (!line || line.startsWith("::")) continue;

                if (line.startsWith("@")) {
                    line = line.slice(1).trim();
                }

                if (/^rem(?:\s|$)/i.test(line)) continue;

                if (/^@?echo\s+off$/i.test(line)) {
                    continue;
                }

                if (/^exit(?:\s|$)/i.test(line)) {
                    break;
                }

                if (/^call\s+/i.test(line)) {
                    const target = line.replace(/^call\s+/i, "").trim();
                    await runBatch(target, depth + 1);
                    continue;
                }

                if (/^pause$/i.test(line)) {
                    print("Press Enter to continue...");
                    break;
                }

                if (/^cls$/i.test(line)) {
                    lines = [];
                    render();
                    continue;
                }

                await execute(line);
            }
        } finally {
            currentDrive = previousDrive;
            currentPath = previousPath;
            render();
        }
    }

    async function downloadFile(url, destination) {
        if (!url) {
            print("Usage: download <url> [destination]");
            return;
        }

        try {
            print("Downloading " + url + "...");

            const response = await fetch(url);

            if (!response.ok) {
                throw new Error("HTTP " + response.status);
            }

            const blob = await response.blob();

            let filename = destination;

            if (!filename) {
                filename = decodeURIComponent(
                    new URL(url).pathname.split("/").pop()
                ) || "download";
            }

            const location = resolvePath(filename);
            const result = getParent(location);

            const parent = result.parent;
            const name = result.name;

            if (!parent || !isDirectory(parent)) {
                throw new Error("Parent directory not found.");
            }

            if (!name) {
                throw new Error("Invalid filename.");
            }

            const drive = drives.get(location.drive);

            if (!drive) {
                throw new Error("Drive not found: " + location.drive);
            }

            if (drive.readonly) {
                throw new Error("Drive is read-only.");
            }

            if (
                Object.prototype.hasOwnProperty.call(parent, name) &&
                isDirectory(parent[name])
            ) {
                throw new Error("Cannot overwrite a directory.");
            }

            parent[name] = blob;

            await saveFilesystem();

            print("Saved to " + location.drive + "/" + location.parts.join("/"));
            print("Size: " + formatSize(blob.size));
        } catch (error) {
            print("Download failed: " + error.message);
        }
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
                    print("download [url] [to]  Download a file");
                    print("wget [url] [to]      Download a file");
                    print("run [file.bat]       Run a batch file");
                    print("batch [file.bat]     Run a batch file");
                    print("drives               List mounted drives");
                    print("mount [drive]        Switch drive");
                    print("unmount [drive]      Unmount drive");
                    print("import [file.zip]    Import ZIP drive");
                    print("history              Command history");
                    print("pingas               PingasGPT status");
                    print("ask [question]       Ask PingasGPT");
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

                case "run":
                case "batch":
                    if (!args[0]) {
                        print("Usage: run [file.bat]");
                        break;
                    }

                    await runBatch(args[0]);
                    break;

                case "ask": {
                    const question = raw.replace(/^\s*ask\s*/i, "").trim();

                    if (!question) {
                        print("Usage: ask [question]");
                        break;
                    }

                    if (
                        !window.PingasGPT ||
                        typeof window.PingasGPT.ask !== "function"
                    ) {
                        print("ERROR: PingasGPT is unavailable.");
                        break;
                    }

                    
                    try {
                        const response = await window.PingasGPT.ask(question);

                        if (response === null || response === undefined) {
                            print("PingasGPT returned no response.");
                        } else if (String(response).trim() === "") {
                            print("PingasGPT returned an empty response.");
                        } else {
                            print(response);
                        }
                    } catch (error) {
                        print("PINGAS ERROR: " + error.message);
                    }

                    break;
                }

                case "pingas":
                    if (window.PingasGPT) {
                        print("PingasGPT is available.");
                    } else {
                        print("PingasGPT is not currently loaded.");
                    }
                    break;

                case "ls":
                case "dir": {
                    const result = requireDirectory(args[0] || ".");
                    listDirectory(result.node);
                    break;
                }

                case "download":
                case "wget":
                    if (!args[0]) {
                        print("Usage: download <url> [destination]");
                        break;
                    }

                    await downloadFile(args[0], args[1]);
                    break;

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

                    if (node === null) {
                        throw new Error("Directory not found.");
                    }

                    if (!isDirectory(node)) {
                        throw new Error("Not a directory.");
                    }

                    requireDrive(location.drive);

                    currentDrive = location.drive;
                    currentPath = location.parts;
                    break;
                }

                case "cat":
                case "read": {
                    if (!args[0]) {
                        throw new Error("Usage: cat [file]");
                    }

                    const result = requirePath(args[0]);

                    if (isDirectory(result.node)) {
                        throw new Error("Cannot read a directory.");
                    }

                    if (result.node instanceof Blob) {
                        print("Cannot display binary file. Use an export command instead.");
                        break;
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

                    if (!parent || !isDirectory(parent)) {
                        throw new Error("Parent directory not found.");
                    }

                    if (!name) {
                        throw new Error("Invalid filename.");
                    }

                    if (
                        Object.prototype.hasOwnProperty.call(parent, name) &&
                        isDirectory(parent[name])
                    ) {
                        throw new Error("Cannot overwrite a directory.");
                    }

                    const drive = drives.get(location.drive);

                    if (!drive) {
                        throw new Error("Drive not found.");
                    }

                    if (drive.readonly) {
                        throw new Error("Drive is read-only.");
                    }

                    parent[name] = args.join(" ");
                    print("File written: " + name);
                    break;
                }

                case "touch": {
                    if (!args[0]) {
                        throw new Error("Usage: touch [file]");
                    }

                    const location = resolvePath(args[0]);
                    const { parent, name } = getParent(location);

                    if (!parent || !isDirectory(parent)) {
                        throw new Error("Parent directory not found.");
                    }

                    if (!name) {
                        throw new Error("Invalid filename.");
                    }

                    const drive = drives.get(location.drive);

                    if (!drive) {
                        throw new Error("Drive not found.");
                    }

                    if (drive.readonly) {
                        throw new Error("Drive is read-only.");
                    }

                    if (!(name in parent)) {
                        parent[name] = "";
                    }

                    print("Created: " + name);
                    break;
                }

                case "mkdir": {
                    if (!args[0]) {
                        throw new Error("Usage: mkdir [directory]");
                    }

                    const location = resolvePath(args[0]);
                    const { parent, name } = getParent(location);

                    if (!parent || !isDirectory(parent)) {
                        throw new Error("Parent directory not found.");
                    }

                    if (!name) {
                        throw new Error("Invalid directory name.");
                    }

                    if (name in parent) {
                        throw new Error("Already exists.");
                    }

                    const drive = drives.get(location.drive);

                    if (!drive) {
                        throw new Error("Drive not found.");
                    }

                    if (drive.readonly) {
                        throw new Error("Drive is read-only.");
                    }

                    parent[name] = {};
                    print("Directory created: " + name);
                    break;
                }

                case "rm": {
                    if (!args[0]) {
                        throw new Error("Usage: rm [path]");
                    }

                    const location = resolvePath(args[0]);
                    const { parent, name } = getParent(location);

                    if (!parent || !isDirectory(parent) || !(name in parent)) {
                        throw new Error("File not found.");
                    }

                    const drive = drives.get(location.drive);

                    if (!drive) {
                        throw new Error("Drive not found.");
                    }

                    if (drive.readonly) {
                        throw new Error("Drive is read-only.");
                    }

                    delete parent[name];
                    print("Deleted: " + name);
                    break;
                }

                case "drives":
                    print("Mounted drives:");

                    for (const [letter, drive] of drives) {
                        print(
                            letter + "  " + drive.name +
                            (drive.readonly ? " [READ ONLY]" : "")
                        );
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
                    if (!args[0]) {
                        throw new Error("Usage: unmount [drive]");
                    }

                    const drive = args[0].toUpperCase();

                    if (drive === "C:") {
                        throw new Error("Cannot unmount system drive.");
                    }

                    if (!drives.has(drive)) {
                        throw new Error("Drive not found.");
                    }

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
                            if (picker.files[0]) {
                                importZip(picker.files[0]);
                            }
                        };

                        picker.click();
                    }
                    break;

                case "history":
                    history.forEach((item, i) => {
                        print((i + 1) + "  " + item);
                    });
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
        } finally {
            if (database) {
                try {
                    await saveFilesystem();
                } catch (error) {
                    print("STORAGE ERROR: " + error.message);
                }
            }
        }
    }

    async function submit() {
        if (busy || !initialized) return;

        const value = command.trim();

        if (!value) {
            command = "";
            cursor = 0;
            syncInput();
            render();
            return;
        }

        print(getPrompt() + command);

        history.push(value);
        historyIndex = history.length;

        command = "";
        cursor = 0;
        scroll = 0;

        syncInput();
        render();

        busy = true;

        try {
            await execute(value);
        } finally {
            busy = false;
            syncInput();
            render();
            focus();
        }
    }

    function focus() {
        input.focus({ preventScroll: true });
    }

    input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            submit();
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

            if (result && isDirectory(result)) {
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

        syncInput();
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

    print("Starting TerminalJr...");
    print("Initializing filesystem...");

    initializeDatabase();

    window.TerminalJr = {
        print,
        clear() {
            lines = [];
            render();
        },
        drives,
        importZip,
        execute,
        saveFilesystem,
        loadFilesystem
    };
