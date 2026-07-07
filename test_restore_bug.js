const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { createServer } = require("./server.js");

async function test() {
  const tmpDir = "/tmp/test_restore_" + Date.now();
  fs.mkdirSync(tmpDir, { recursive: true });
  
  const dbPath = path.join(tmpDir, "test.sqlite");
  const backupsDir = path.join(tmpDir, "backups");
  fs.mkdirSync(backupsDir, { recursive: true });
  
  const app = createServer({ dbPath, staticDir: __dirname });
  const port = 0;
  const server = app.server;
  
  await new Promise((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });
  
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;
  
  try {
    console.log("Test 1: POST /api/restore with missing file parameter");
    const res1 = await fetch(`${base}/api/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})  // no file parameter
    });
    const body1 = await res1.json();
    console.log("Status:", res1.status);
    console.log("Response:", body1);
    console.log();
    
    console.log("Test 2: POST /api/restore with file=null");
    const res2 = await fetch(`${base}/api/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file: null })
    });
    const body2 = await res2.json();
    console.log("Status:", res2.status);
    console.log("Response:", body2);
    console.log();
    
    console.log("Test 3: POST /api/restore with file=undefined");
    const res3 = await fetch(`${base}/api/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file: undefined })
    });
    const body3 = await res3.json();
    console.log("Status:", res3.status);
    console.log("Response:", body3);
    
  } finally {
    server.close();
    app.close();
    // Clean up
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test().catch(console.error);
