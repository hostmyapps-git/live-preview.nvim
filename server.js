const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const path = require("path");
const fs = require("fs");
const bodyParser = require("body-parser");
const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const payloadLimit = "100mb";
let lastContent = null;
let currentFileDir = null; // absolute path of the previewed file folder
let serveFileDirEnabled = false; // represents config.general.serveFileDir

// Middleware
app.use(bodyParser.text({ type: "*/*", limit: payloadLimit}));
app.use(express.static(path.join(__dirname, "static")));
app.use("/preview", (req,res,next) => {
	if (!serveFileDirEnabled || !currentFileDir) {
		console.log("404","Preview directory not enabled");
		return res.status(404).send ("Preview directory not enabled");
	}
	const requested = req.path.slice(1);
	const requestedPath = path.resolve (currentFileDir, requested);
	if (!requestedPath.startsWith(currentFileDir + path.sep) &&
		requestedPath !== currentFileDir) {
		console.log("403","Forbidden: path traversal attempt");
		return res.status(403).send("Forbidden: path traversal attempt");
	}
	console.log('>>> /preview hit');
	console.log('serveFileDirEnabled:', serveFileDirEnabled);
	console.log('currentFileDir:', currentFileDir);
	console.log('requested:', requested);
	console.log('resolved path:', requestedPath);
	express.static(currentFileDir)(req,res,next);
});
app.use((err, req, res, next) => {
	const fs = require("fs");
	const path = require("path");
	const logPath = path.join(__dirname, "server_error.log");
	// catch typical bodyparser errors
	if (err.type === "entity.too.large" || err.status === 413) {
		const msg = `[${new Date().toISOString()}] Payload to large (${req.headers["content-length"] || "?"} Bytes), only ${payloadLimit} allowed.\n`;
		fs.appendFileSync(logPath, msg);
		console.error(msg.trim());
		return res.status(413).send("Payload Too Large");
	}
	// general fallback
	const msg = `[${new Date().toISOString()}] unexpected server error: ${err.message}\n`;
	fs.appendFileSync(logPath, msg);
	console.error(msg.trim());
	res.status(500).send("Internal Server Error");
});

// POST /update – receive data vom neovim
app.post("/update", (req, res) => {
	try {
		const data = JSON.parse(req.body);
		// 🔍 Debug-Log 
		const payloadPath = path.join(__dirname, "last_payload.json");
		fs.writeFile(payloadPath, req.body, (err) => {
			if (err) console.error("Error writing last_payload.json:", err);
		});
		lastContent = data;
		console.log(data.config.general);
		if (data.config?.general?.serveFileDir){
			serveFileDirEnabled = true;
			if (data.fileDir) {
				currentFileDir = path.resolve(data.fileDir); // nomalize
				console.log(currentFileDir);
			}
		}
		else {
			serveFileDirEnabled = false;
			currentFileDir = null;
		}
		wss.clients.forEach((client) => {
			if (client.readyState === WebSocket.OPEN) {
				client.send(JSON.stringify(data));
			}
		});
		//console.log("server update successful");
		res.sendStatus(200);
	} catch (e) {
		console.error("❌ Fehler beim Parsen:", e);
		res.sendStatus(400);
	}
});

// 🛑 POST /exit – Server exit (e.g. VimLeave)
app.post("/exit", (req, res) => {
	console.log("🛑 Exit-Command received – Server shut down.");
	res.sendStatus(200);
	shutdown("POST /exit");
});

// WebSocket: establish connection + Ping/Pong
wss.on("connection", (ws) => {
	console.log("🔌 Browser connected");
	ws.isAlive = true;

	ws.on("pong", () => {
		ws.isAlive = true;
	});

	if (lastContent) {
		ws.send(JSON.stringify(lastContent));
	}
});

// ♻️ Ping all 30 seconds → keep connection alive
const interval = setInterval(() => {
	wss.clients.forEach((ws) => {
		if (ws.isAlive === false) {
			console.log("⚠️ Verbindung closed – WebSocket-Termination");
			return ws.terminate();
		}
		ws.isAlive = false;
		ws.ping();
	});
}, 30000);

wss.on("close", () => {
	clearInterval(interval);
});

// 🔒 Server starten mit Fehlerbehandlung
const PORT = 8765;
server.listen(PORT, "127.0.0.1", () => {
	console.log(`✅ Server running: http://localhost:${PORT}`);
});

server.on("error", (err) => {
	if (err.code === "EADDRINUSE") {
		console.error(`❌ Port ${PORT} is already in use.`);
	} else {
		console.error("❌ Server Error:", err);
	}
	process.exit(1);
});

process.on("SIGINT", () => shutdown ("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

function shutdown(source) {
	console.log(`Shoutdown initiated (${source}) - Server shutting down.`);
	clearInterval(interval);
	wss.clients.forEach( (ws) => {
		try{
			ws.terminate();
		}
		catch (e){}
	});
	wss.close(()=>{
		server.close(()=>{
			console.log("Server Process closed cleanly");
			process.exit(0);
		});
	})
	setTimeout(() => process.exit(0), 500).unref();
}
