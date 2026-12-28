// Compatibility helpers for legacy browser suites only (synthetic HTTP fixtures).
function mockHistory(rows, p) {
  return rows
    .filter(m => !p.p_query || m.content.toLowerCase().includes(p.p_query.toLowerCase()))
    .filter(m => !p.p_before_time || m.created_at < p.p_before_time || (m.created_at === p.p_before_time && m.id < p.p_before_id))
    .sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
    .slice(0,50);
}
function sampleMessages(user,partner){
 return [
 {id:"77777777-7777-4777-8777-777777777777",user_id:partner,content:"¿Ya tienes un plan para este fin de semana?",reply_to:null,read_at:"2026-12-27T20:00:00Z",created_at:"2026-12-27T19:58:00Z"},
 {id:"88888888-8888-4888-8888-888888888888",user_id:user.id,content:"Sí, tengo una idea para los dos.",reply_to:null,read_at:null,created_at:"2026-12-27T20:00:00Z"},
 ];
}
module.exports={mockHistory,sampleMessages};
