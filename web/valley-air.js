// The same low evening haze sits in front of trees, buildings and ground.
// Ground hollows retain more haze than ridges at the same camera distance.
export const valleyAir = `
  vec3 valleyMist(vec3 colour,vec3 world,float depth){
    vec3 ray=world-cameraPosition;float d=length(ray);
    float forward=pow(max(0.,dot(ray/max(.001,d),vec3(.431,.156,-.889))),3.);
    float altitude=.36*cameraPosition.y+.64*world.y;
    float thickness=.00014+.00050*exp(-max(-24.,altitude)*.021);
    float haze=1.-exp(-thickness*d*(.86+.25*forward));
    vec3 air=mix(vec3(.27,.30,.35),vec3(.53,.39,.295),forward);
    air=mix(air,mix(vec3(.28,.285,.355),vec3(.305,.255,.28),forward),.70*smoothstep(1300.,3900.,d));
    return mix(colour,air,haze*smoothstep(8.,73.,depth));
  }
`;
