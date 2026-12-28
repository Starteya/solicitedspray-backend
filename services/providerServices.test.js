const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const axios = require('axios');

const originalApiKeys = {
  YOUTUBE_API_KEY: process.env.YOUTUBE_API_KEY,
  VIMEO_ACCESS_TOKEN: process.env.VIMEO_ACCESS_TOKEN,
};

process.env.YOUTUBE_API_KEY = 'test-youtube-key';
process.env.VIMEO_ACCESS_TOKEN = 'test-vimeo-token';

const searchYouTubeVideos = require('./youtubeService');
const searchVimeoVideos = require('./vimeoService');

after(() => {
  for (const [key, value] of Object.entries(originalApiKeys)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('maps YouTube search results and sends the expected request parameters', async (t) => {
  const axiosGet = t.mock.method(axios, 'get', async () => ({
    data: {
      items: [{
        id: { videoId: 'youtube-video-1' },
        snippet: {
          title: 'Route video',
          description: 'Climbing a route',
          thumbnails: { high: { url: 'https://img.example/youtube.jpg' } },
        },
      }],
    },
  }));

  const videos = await searchYouTubeVideos('Route 5.10a');

  assert.deepEqual(videos, [{
    platform: 'YouTube',
    url: 'https://www.youtube.com/watch?v=youtube-video-1',
    title: 'Route video',
    description: 'Climbing a route',
    thumbnail: 'https://img.example/youtube.jpg',
  }]);
  assert.deepEqual(axiosGet.mock.calls[0].arguments, [
    'https://www.googleapis.com/youtube/v3/search',
    {
      params: {
        part: 'snippet',
        q: 'Route 5.10a',
        type: 'video',
        maxResults: 5,
        key: 'test-youtube-key',
      },
    },
  ]);
});

test('returns no YouTube videos when the provider request fails', async (t) => {
  t.mock.method(axios, 'get', async () => {
    throw new Error('provider connection details');
  });
  t.mock.method(console, 'error', () => {});

  assert.deepEqual(await searchYouTubeVideos('Route'), []);
});

test('maps Vimeo results and uses the last available picture size', async (t) => {
  const axiosGet = t.mock.method(axios, 'get', async () => ({
    data: {
      data: [{
        link: 'https://vimeo.com/video-1',
        name: 'Vimeo route video',
        description: 'Climbing a route',
        pictures: {
          sizes: [
            { link: 'https://img.example/small.jpg' },
            { link: 'https://img.example/large.jpg' },
          ],
        },
      }],
    },
  }));

  const videos = await searchVimeoVideos('Route 5.10a');

  assert.deepEqual(videos, [{
    platform: 'Vimeo',
    url: 'https://vimeo.com/video-1',
    title: 'Vimeo route video',
    description: 'Climbing a route',
    thumbnail: 'https://img.example/large.jpg',
  }]);
  assert.deepEqual(axiosGet.mock.calls[0].arguments, [
    'https://api.vimeo.com/videos',
    {
      headers: { Authorization: 'Bearer test-vimeo-token' },
      params: { query: 'Route 5.10a', per_page: 5 },
    },
  ]);
});

test('uses an empty Vimeo thumbnail when pictures are unavailable', async (t) => {
  t.mock.method(axios, 'get', async () => ({
    data: {
      data: [{
        link: 'https://vimeo.com/video-2',
        name: 'Video without pictures',
        description: '',
      }],
    },
  }));

  const videos = await searchVimeoVideos('Route');

  assert.equal(videos[0].thumbnail, '');
});

test('returns no Vimeo videos when the provider request fails', async (t) => {
  t.mock.method(axios, 'get', async () => {
    throw new Error('provider connection details');
  });
  t.mock.method(console, 'error', () => {});

  assert.deepEqual(await searchVimeoVideos('Route'), []);
});
