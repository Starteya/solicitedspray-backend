const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const scriptPath = path.join(__dirname, 'loadRoutes.js');
const scriptSource = fs.readFileSync(scriptPath, 'utf8');

const runLoaderWithStubs = async (fixture) => {
  const calls = [];
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });

  const routeModel = {
    async deleteMany(...args) {
      calls.push({ method: 'deleteMany', args });
    },
    async insertMany(...args) {
      calls.push({ method: 'insertMany', args });
    },
  };
  const fakeMongoose = {
    async connect(uri) {
      calls.push({ method: 'connect', args: [uri] });
    },
  };
  const fakeFs = {
    readdirSync(directory) {
      calls.push({ method: 'readdirSync', args: [directory] });
      return ['fixture.json'];
    },
  };
  const fakeProcess = {
    env: { MONGO_URI: 'mongodb://test-only.invalid/test-routes' },
    exit(code) {
      finish(code);
    },
  };
  const fakeRequire = (request) => {
    if (request === 'dotenv') return { config() {} };
    if (request === 'mongoose') return fakeMongoose;
    if (request === '../models/Route') return routeModel;
    if (request === 'fs') return fakeFs;
    if (request === 'path') return path;
    if (request === '../../backend/data/fixture.json') return fixture;
    throw new Error(`Unexpected loader dependency: ${request}`);
  };

  vm.runInNewContext(scriptSource, {
    require: fakeRequire,
    __dirname: path.dirname(scriptPath),
    process: fakeProcess,
    console: {
      log() {},
      error() {},
    },
  }, { filename: scriptPath });

  const exitCode = await finished;
  return { calls, exitCode };
};

test('loads route data using only stubbed database and filesystem dependencies', async () => {
  const { calls, exitCode } = await runLoaderWithStubs({
    'Granite Wall': {
      area: 'Yosemite',
      location: 'California',
      routes: [{
        name: 'Blue Sky',
        grade: '6a',
        sector: 'Upper Wall',
        YDS: '5.10a',
      }],
    },
  });

  assert.equal(exitCode, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    { method: 'connect', args: ['mongodb://test-only.invalid/test-routes'] },
    { method: 'deleteMany', args: [] },
    { method: 'readdirSync', args: [path.join(path.dirname(scriptPath), '../../backend/data')] },
    {
      method: 'insertMany',
      args: [[{
        name: 'Blue Sky',
        grade: '6a',
        sector: 'Upper Wall',
        yds: '5.10a',
        crag: 'Granite Wall',
        area: 'Yosemite',
        location: 'California',
        country: 'fixture',
      }]],
    },
  ]);
});
