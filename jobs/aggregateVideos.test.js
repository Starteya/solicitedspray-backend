const assert = require('node:assert/strict');
const Module = require('node:module');
const { after, beforeEach, test } = require('node:test');

let routeBatch;
let routeCount;
let youtubeImplementation;
let vimeoImplementation;
let findArguments;
let capturedSkip;
let capturedLimit;
let countQueries;
let updates;

const routeModel = {
  find(...args) {
    findArguments = args;
    return {
      skip(value) {
        capturedSkip = value;
        return this;
      },
      limit(value) {
        capturedLimit = value;
        return this;
      },
      lean() {
        return Promise.resolve(routeBatch);
      },
    };
  },
  async countDocuments(query) {
    countQueries.push(query);
    return routeCount;
  },
  async updateOne(filter, update) {
    updates.push({ filter, update });
    return { acknowledged: true };
  },
};

const searchYouTubeVideos = (...args) => youtubeImplementation(...args);
const searchVimeoVideos = (...args) => vimeoImplementation(...args);
const mockedModules = new Map();

const mockModule = (request, exports) => {
  const filename = require.resolve(request);
  if (!mockedModules.has(filename)) {
    mockedModules.set(filename, require.cache[filename]);
  }
  const module = new Module(filename);
  module.filename = filename;
  module.loaded = true;
  module.exports = exports;
  require.cache[filename] = module;
};

mockModule('../models/Parameter', {});
mockModule('../models/Route', routeModel);
mockModule('../services/youtubeService', searchYouTubeVideos);
mockModule('../services/vimeoService', searchVimeoVideos);
mockModule('dotenv', { config() {} });

const aggregateVideos = require('./aggregateVideos');
const aggregateVideosModulePath = require.resolve('./aggregateVideos');

after(() => {
  delete require.cache[aggregateVideosModulePath];
  for (const [filename, originalModule] of mockedModules) {
    if (originalModule) require.cache[filename] = originalModule;
    else delete require.cache[filename];
  }
});

beforeEach(() => {
  routeBatch = [];
  routeCount = 1;
  youtubeImplementation = async () => [];
  vimeoImplementation = async () => [];
  findArguments = undefined;
  capturedSkip = undefined;
  capturedLimit = undefined;
  countQueries = [];
  updates = [];
});

const withoutRealWaits = async (run) => {
  const originalSetTimeout = global.setTimeout;
  global.setTimeout = (callback, ...args) => {
    queueMicrotask(() => callback(...args));
    return { unref() {} };
  };

  try {
    return await run();
  } finally {
    global.setTimeout = originalSetTimeout;
  }
};

const silenceLogs = (t) => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
};

const route = (overrides = {}) => ({
  _id: 'route-1',
  name: 'Blue Sky',
  grade: '6a',
  yds: '5.10a',
  crag: 'Granite Wall',
  area: 'North Face',
  ...overrides,
});

test('returns an empty result and applies the requested batch offset and size', async (t) => {
  silenceLogs(t);

  const result = await withoutRealWaits(() => aggregateVideos(7, 3));

  assert.deepEqual(result, { processed: 0, success: true });
  assert.deepEqual(findArguments, []);
  assert.equal(capturedSkip, 7);
  assert.equal(capturedLimit, 3);
  assert.equal(countQueries.length, 0);
  assert.equal(updates.length, 0);
});

test('filters and deduplicates provider videos before updating a unique route', async (t) => {
  silenceLogs(t);
  routeBatch = [route()];
  youtubeImplementation = async (query) => {
    assert.equal(query, 'Blue Sky 5.10a');
    return [
      {
        platform: 'YouTube',
        url: 'https://videos.example/shared',
        title: 'Blue Sky 5.10a',
        description: '',
      },
      {
        platform: 'YouTube',
        url: 'https://videos.example/date',
        title: 'Blue Sky 5.10a 01.02.2024',
        description: 'Granite Wall',
      },
      {
        platform: 'YouTube',
        url: 'https://videos.example/youtube',
        title: 'Blue Sky at Granite Wall',
        description: '',
      },
    ];
  };
  vimeoImplementation = async (query) => {
    assert.equal(query, 'Blue Sky 5.10a');
    return [
      {
        platform: 'Vimeo',
        url: 'https://videos.example/shared',
        title: 'Blue Sky at Granite Wall',
        description: '',
      },
      {
        platform: 'Vimeo',
        url: 'https://videos.example/vimeo',
        title: 'Blue Sky at Granite Wall',
        description: '',
      },
    ];
  };

  const result = await withoutRealWaits(() => aggregateVideos(2, 1));

  assert.deepEqual(result, { processed: 1, success: true });
  assert.equal(capturedSkip, 2);
  assert.equal(capturedLimit, 1);
  assert.deepEqual(countQueries, [{ name: 'Blue Sky', grade: '6a' }]);
  assert.deepEqual(updates, [{
    filter: { _id: 'route-1' },
    update: {
      $set: {
        videos: [
          {
            platform: 'Vimeo',
            url: 'https://videos.example/shared',
            title: 'Blue Sky at Granite Wall',
            description: '',
          },
          {
            platform: 'YouTube',
            url: 'https://videos.example/youtube',
            title: 'Blue Sky at Granite Wall',
            description: '',
          },
          {
            platform: 'Vimeo',
            url: 'https://videos.example/vimeo',
            title: 'Blue Sky at Granite Wall',
            description: '',
          },
        ],
      },
    },
  }]);
});

test('requires a location and grade match for ambiguous routes', async (t) => {
  silenceLogs(t);
  routeBatch = [route({ name: 'Twin Route' })];
  routeCount = 2;
  youtubeImplementation = async () => [
    {
      platform: 'YouTube',
      url: 'https://videos.example/location-and-grade',
      title: 'Twin Route at Granite Wall 5.10a',
      description: '',
    },
    {
      platform: 'YouTube',
      url: 'https://videos.example/location-only',
      title: 'Twin Route at Granite Wall',
      description: '',
    },
    {
      platform: 'YouTube',
      url: 'https://videos.example/grade-only',
      title: 'Twin Route 5.10a',
      description: '',
    },
  ];

  await withoutRealWaits(() => aggregateVideos(0, 10));

  assert.deepEqual(updates[0].update.$set.videos.map((video) => video.url), [
    'https://videos.example/location-and-grade',
  ]);
});

test('writes an empty videos array when neither provider returns a match', async (t) => {
  silenceLogs(t);
  routeBatch = [route()];

  const result = await withoutRealWaits(() => aggregateVideos());

  assert.deepEqual(result, { processed: 1, success: true });
  assert.deepEqual(updates[0], {
    filter: { _id: 'route-1' },
    update: { $set: { videos: [] } },
  });
});

test('propagates YouTube errors without updating the route', async (t) => {
  silenceLogs(t);
  routeBatch = [route()];
  youtubeImplementation = async () => {
    throw new Error('YouTube unavailable');
  };

  await assert.rejects(
    withoutRealWaits(() => aggregateVideos()),
    /YouTube unavailable/,
  );
  assert.equal(updates.length, 0);
});

test('continues with YouTube matches when Vimeo fails', async (t) => {
  silenceLogs(t);
  routeBatch = [route()];
  youtubeImplementation = async () => [{
    platform: 'YouTube',
    url: 'https://videos.example/youtube',
    title: 'Blue Sky at Granite Wall',
    description: '',
  }];
  vimeoImplementation = async () => {
    throw new Error('Vimeo unavailable');
  };

  const result = await withoutRealWaits(() => aggregateVideos());

  assert.deepEqual(result, { processed: 1, success: true });
  assert.deepEqual(updates[0].update.$set.videos.map((video) => video.url), [
    'https://videos.example/youtube',
  ]);
});
