class EventEmitter {
  setMaxListeners() {}
  on() {}
  off() {}
  removeListener() {}
  emit() {}
}
module.exports = Object.assign(EventEmitter, { EventEmitter });
