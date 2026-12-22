const express = require('express');
const api = express.Router();

api.use('/youtube', require('./modules/youtube'));
api.use('/scheduler', require('./scheduler/routes'));

module.exports = api;
