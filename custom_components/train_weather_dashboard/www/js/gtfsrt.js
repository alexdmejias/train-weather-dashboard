// A small GTFS-realtime decoder: reads the protobuf wire format directly and
// keeps only the fields the dashboard uses (trip updates and alerts), so no
// protobuf library is needed. Field numbers are from gtfs-realtime.proto.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const utf8 = new TextDecoder('utf-8');

  class Reader {
    constructor(buf, start, end) {
      this.b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      this.pos = start || 0;
      this.end = end == null ? this.b.length : end;
    }
    more() { return this.pos < this.end; }
    varint() {          // up to 64 bits; exact for values below 2^53 (timestamps are)
      let result = 0, mul = 1, byte;
      do {
        if (this.pos >= this.end) throw new Error('truncated varint');
        byte = this.b[this.pos++];
        result += (byte & 0x7f) * mul;
        mul *= 128;
      } while (byte & 0x80);
      return result;
    }
    tag() { const t = this.varint(); return [Math.floor(t / 8), t % 8]; }
    bytes() {
      const n = this.varint();
      const s = this.pos;
      this.pos += n;
      if (this.pos > this.end) throw new Error('truncated field');
      return [s, this.pos];
    }
    string() { const [s, e] = this.bytes(); return utf8.decode(this.b.subarray(s, e)); }
    sub() { const [s, e] = this.bytes(); return new Reader(this.b, s, e); }
    skip(wire) {
      if (wire === 0) this.varint();
      else if (wire === 1) this.pos += 8;
      else if (wire === 2) this.bytes();
      else if (wire === 5) this.pos += 4;
      else throw new Error(`unsupported wire type ${wire}`);
    }
  }

  // read a message: handlers[field] = (reader, wire) => void; others are skipped
  function read(r, handlers) {
    while (r.more()) {
      const [field, wire] = r.tag();
      const h = handlers[field];
      if (h) h(r, wire); else r.skip(wire);
    }
  }

  function tripDescriptor(r) {
    const t = { trip_id: '', route_id: '' };
    read(r, { 1: x => { t.trip_id = x.string(); }, 5: x => { t.route_id = x.string(); } });
    return t;
  }

  function stopTimeEvent(r) {
    const e = { time: 0, delay: 0 };
    read(r, { 1: x => { e.delay = x.varint(); }, 2: x => { e.time = x.varint(); } });
    return e;
  }

  function stopTimeUpdate(r) {
    const u = { stop_id: '', arrival: null, departure: null };
    read(r, {
      4: x => { u.stop_id = x.string(); },
      2: x => { u.arrival = stopTimeEvent(x.sub()); },
      3: x => { u.departure = stopTimeEvent(x.sub()); },
    });
    return u;
  }

  function tripUpdate(r) {
    const t = { trip: { trip_id: '', route_id: '' }, stop_time_update: [] };
    read(r, {
      1: x => { t.trip = tripDescriptor(x.sub()); },
      2: x => { t.stop_time_update.push(stopTimeUpdate(x.sub())); },
    });
    return t;
  }

  function translatedString(r) {
    const out = [];
    read(r, {
      1: x => {
        const t = { text: '', language: '' };
        read(x.sub(), { 1: y => { t.text = y.string(); }, 2: y => { t.language = y.string(); } });
        out.push(t);
      },
    });
    return out;
  }

  function alert(r) {
    const a = { active_period: [], informed_entity: [], header_text: [], description_text: [] };
    read(r, {
      1: x => {
        const p = { start: 0, end: 0 };
        read(x.sub(), { 1: y => { p.start = y.varint(); }, 2: y => { p.end = y.varint(); } });
        a.active_period.push(p);
      },
      5: x => {
        const e = { route_id: '', stop_id: '' };
        read(x.sub(), { 2: y => { e.route_id = y.string(); }, 5: y => { e.stop_id = y.string(); } });
        a.informed_entity.push(e);
      },
      10: x => { a.header_text = translatedString(x.sub()); },
      11: x => { a.description_text = translatedString(x.sub()); },
    });
    return a;
  }

  // FeedMessage → { timestamp (seconds), entity: [{ id, trip_update?, alert? }] }
  function decode(buf) {
    const feed = { timestamp: 0, entity: [] };
    read(new Reader(buf), {
      1: x => { read(x.sub(), { 3: y => { feed.timestamp = y.varint(); } }); },
      2: x => {
        const ent = { id: '' };
        read(x.sub(), {
          1: y => { ent.id = y.string(); },
          3: y => { ent.trip_update = tripUpdate(y.sub()); },
          5: y => { ent.alert = alert(y.sub()); },
        });
        feed.entity.push(ent);
      },
    });
    return feed;
  }

  TWD.gtfsrt = { decode, Reader };
})(typeof window !== 'undefined' ? window : globalThis);
