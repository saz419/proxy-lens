const { spawn } = require("child_process");

const processes = [];

function startProcess(name, file) {
  const child = spawn(process.execPath, [file], {
    env: process.env,
    stdio: "inherit"
  });

  child.on("exit", (code, signal) => {
    const reason = signal ? `signal ${signal}` : `code ${code}`;
    console.log(`${name} exited with ${reason}`);

    for (const proc of processes) {
      if (proc.pid && proc.pid !== child.pid) {
        proc.kill("SIGTERM");
      }
    }

    process.exit(code || 0);
  });

  processes.push(child);
}

function shutdown() {
  for (const proc of processes) {
    if (proc.pid) {
      proc.kill("SIGTERM");
    }
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startProcess("proxylens-proxy", "server.js");
startProcess("observer-server", "observer-server.js");
