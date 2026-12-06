// js/services/etaService.js
import { api } from '/js/api.js';

export const etaService = {
  haversine(lat1,lng1,lat2,lng2){
    const R=6371; const dLat=(lat2-lat1)*Math.PI/180; const dLng=(lng2-lng1)*Math.PI/180;
    const a=Math.sin(dLat/2)**2+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
    return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
  },
  // `data` lets callers that already loaded routes/terminals/logs reuse them
  // instead of refetching for every trip being rendered.
  async estimate(trip, data = null) {
    const routes = data?.routes ?? await api.routes.list();
    const terminals = data?.terminals ?? await api.terminals.list();
    const logs = data?.logs ?? await api.gpsLogs.list();
    const route = routes.find(r=>r.id===trip.route_id);
    const dest = terminals.find(t=>t.id===route?.destination_terminal_id);
    // Only recent points describe where the vessel is right now; older logs may
    // come from a previous sharing session at a completely different place.
    const now = Date.now();
    const recent = logs
      .filter(l=>l.boat_id===trip.boat_id && now-new Date(l.recorded_at).getTime()<=15*60000)
      .sort((a,b)=>new Date(a.recorded_at)-new Date(b.recorded_at));
    // A live ETA needs at least two recent points showing real progress. A
    // single share, a phone sitting still, or points left over from another
    // session say nothing about where the vessel is heading, so there is no
    // estimate; callers keep the scheduled ETA instead of a fabricated time.
    if (recent.length<2 || !dest) return null;
    const first = recent[0];
    const last = recent[recent.length-1];
    const dt = (new Date(last.recorded_at)-new Date(first.recorded_at))/3600000;
    const traveled = this.haversine(first.lat,first.lng,last.lat,last.lng);
    const speed = dt>0 ? traveled/dt : 0;
    // GPS jitter from a phone sitting still is not vessel movement either.
    if (speed<2 || traveled<0.1) return null;
    const remaining = this.haversine(last.lat,last.lng,dest.lat,dest.lng);
    const safeSpeed = Math.max(speed, 5);
    const hours = remaining/safeSpeed;
    return new Date(now+hours*3600000).toISOString();
  }
};
