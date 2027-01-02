module.exports = {
	testEnvironment: 'node',
	roots: ['<rootDir>/test', '<rootDir>/src'],
	testMatch: ['<rootDir>/test/**/*.test.js'],
	setupFilesAfterEnv: ['<rootDir>/test/helpers/setup.js'],
	collectCoverageFrom: ['src/**/*.js'],
	// The tests get their own Babel settings instead of babel.config.js, which
	// always adds the istanbul plugin. Jest does its own coverage instrumentation.
	transform: {
		'^.+\\.js$': [
			'babel-jest',
			{
				babelrc: false,
				configFile: false,
				presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
			},
		],
	},
};
