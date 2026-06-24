module.exports = {
  testEnvironment: 'jsdom',
  setupFiles: ['./test/setup.js'],
  collectCoverageFrom: ['src/**/*.js'],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'text-summary', 'lcov'],
};
