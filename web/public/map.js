var STREET_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
var SATELLITE_STYLE = {
    version: 8,
    sources: {
        satellite: {
            type: 'raster',
            tiles: [
                'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'
            ],
            tileSize: 256,
            attribution: '© Sentinel-2 cloudless by <a href="https://s2maps.eu">EOX</a>'
        }
    },
    layers: [{
        id: 'satellite',
        type: 'raster',
        source: 'satellite'
    }]
};

var isSatelliteView = false;
var isAirspaceVisible = true;
var lastThermalData = null;
var lastAirspaceData = null;

var map = new maplibregl.Map({
    container: 'map',
    style: STREET_STYLE,
    center: [17.211814, 59.101584], //Vängsö
    zoom: 10,
    maxZoom:12,
    minZoom:8
});

var prev_upperLat = 0;
var prev_lowerLat = 0;
var prev_lowerLon = 0;
var prev_upperLon = 0;

var max_fetched_upperLat = 0;
var max_fetched_lowerLat = 0;
var max_fetched_lowerLon = 0;
var max_fetched_upperLon = 0;

var moves_since_last_fetch = 0;

var generateRequest = function(offset){
  var bounds = map.getBounds();
  var ne = bounds.getNorthEast();
  var sw = bounds.getSouthWest();
  upperLat = ne.lat + offset;
  lowerLat = sw.lat - offset;
  lowerLon = sw.lng - offset;
  upperLon = ne.lng + offset;

  if (offset != 0) {
    max_fetched_upperLat = ne.lat + offset;
    max_fetched_lowerLat = sw.lat - offset;
    max_fetched_lowerLon = sw.lng - offset;
    max_fetched_upperLon = ne.lng + offset;
  }


  var request = {
          "geometry.coordinates":{
            "top_left":{
              "lat":upperLat,
              "lon":lowerLon
            },
            "bottom_right":{
              "lat":lowerLat,
              "lon":upperLon
            }
          }
          ,
          "pilots":[]
          ,
          "clubs":[]
  };

  pilotFilter.forEach(function(pilot){
    request.pilots.push(pilot);
  })
  clubFilter.forEach(function(club){
    request.clubs.push(club);
  })
  return JSON.stringify(request);
}


//--------------------------------------------//
//            Requests to webserver
//--------------------------------------------//

var getLocalThermalcount = function(){
  data = generateRequest(0);
  $.ajax({
    type: "POST",
    url: "thermals/countinbox",
    data: data,
    success: countinboxHandeler,
    contentType:"application/json"
  });
}

var getLocalThermals = function(){
  getLocalThermalcount();
  data = generateRequest(0.3);
  $.ajax({
    type: "POST",
    url: "thermals/fetch",
    data: data,
    success: getLocalThermalsHandeler,
    contentType:"application/json"
  });
}

var getGlobalThermalCount = function(){
  $.ajax({
    type: "GET",
    url: "thermals/count",
    success: globalCountHandeler
  });
}


//--------------------------------------------//
//       Webserver response handelers
//--------------------------------------------//

var getLocalThermalsHandeler = function(data){
  let geolist = data.list;
  var first = true;
  addPointsToMap({"features": geolist});
}

var globalCountHandeler = function(data){
  document.getElementById('tot-nrt').innerHTML = data.count;
}

var countinboxHandeler = function(data){
  let numberOfThermals = data.count;
  if (numberOfThermals == 10000) {
    document.getElementById('nrt').innerHTML = "10000 (max)";
  }else{
    document.getElementById('nrt').innerHTML = numberOfThermals;
  }
}


//--------------------------------------------//
//               Map creation
//--------------------------------------------//

var velStop = [
    [0, 0],
    [1, 20],
    [2, 35],
    [3, 40]
]

map.on('moveend', function(){
  let bounds = map.getBounds();
  let ne = bounds.getNorthEast();
  let sw = bounds.getSouthWest();
  let epsilon = 0.000001;
  //Check if map has actually moved
  if(Math.abs(prev_upperLat - ne.lat)<epsilon && Math.abs(prev_lowerLat - sw.lat)<epsilon && Math.abs(prev_lowerLon - sw.lng)<epsilon && Math.abs(prev_upperLon - ne.lng)<epsilon){ return; }
    moves_since_last_fetch++;
    if ((moves_since_last_fetch < 6) && (max_fetched_upperLat >= ne.lat) && (max_fetched_lowerLat <= sw.lat) && (max_fetched_lowerLon <= sw.lng) && (max_fetched_upperLon >= ne.lng)) {
      //We have zoomed in, no new fetch is neccesary, but recalc of thermals is
      getLocalThermalcount();
    }else {
      //console.log( (max_fetched_lowerLon + " "+ sw.lng));
      moves_since_last_fetch = 0;
      getLocalThermals()
    }
    prev_upperLat = ne.lat;
    prev_lowerLat = sw.lat;
    prev_lowerLon = sw.lng;
    prev_upperLon = ne.lng;
});

var toggleSatelliteView = function(){
    var toggle = document.getElementById('satellite-toggle');
    isSatelliteView = toggle.checked;
    map.setStyle(isSatelliteView ? SATELLITE_STYLE : STREET_STYLE);
};

var AIRSPACE_FILL_COLORS = [
    'match', ['get', 'airspaceType'],
    'TMA', 'rgba(0, 0, 0, 0)',
    'TIZ', 'rgba(255, 245, 170, 0.34)',
    'TIA', 'rgba(255, 228, 120, 0.28)',
    'CTR', 'rgba(200, 210, 255, 0.32)',
    'D', 'rgba(255, 100, 100, 0.22)',
    'R', 'rgba(255, 100, 100, 0.22)',
    'rgba(0, 0, 0, 0)'
];

var AIRSPACE_LINE_COLORS = [
    'match', ['get', 'airspaceType'],
    'TMA', 'rgba(30, 100, 255, 0.95)',
    'TIZ', 'rgba(230, 190, 0, 0.95)',
    'TIA', 'rgba(200, 155, 0, 0.95)',
    'CTR', 'rgba(165, 175, 245, 0.95)',
    'D', 'rgba(198, 40, 40, 0.95)',
    'R', 'rgba(198, 40, 40, 0.95)',
    'rgba(0, 0, 0, 0)'
];

var getLayerBeforeThermals = function(){
    if (map.getLayer('cluster-1')) {
        return 'cluster-1';
    }
    return undefined;
};

var AIRSPACE_POLYGON_FILTER = ['!=', ['get', 'airspaceType'], 'AIRPORT'];

var AIRPORT_RUNWAY_FILTER = ['all',
    ['==', ['get', 'airspaceType'], 'AIRPORT'],
    ['==', ['get', 'hasPavedRunway'], true]
];

var ensureRunwayIcon = function(callback){
    if (map.hasImage('runway-line')) {
        callback();
        return;
    }
    var size = 32;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    ctx.strokeStyle = 'rgba(30, 100, 255, 0.95)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2, size / 2);
    ctx.lineTo(size - 2, size / 2);
    ctx.stroke();
    map.addImage('runway-line', ctx.getImageData(0, 0, size, size), { pixelRatio: 1 });
    callback();
};

var removeAirspaceFromMap = function(){
    if (!map.getSource('airspace')) {
        return;
    }
    if (map.getLayer('airspace-fill')) {
        map.removeLayer('airspace-fill');
    }
    if (map.getLayer('airspace-line')) {
        map.removeLayer('airspace-line');
    }
    if (map.getLayer('airspace-runway')) {
        map.removeLayer('airspace-runway');
    }
    if (map.getLayer('airspace-airport')) {
        map.removeLayer('airspace-airport');
    }
    map.removeSource('airspace');
};

var addAirspaceLayers = function(beforeId){
    map.addLayer({
        id: 'airspace-fill',
        type: 'fill',
        source: 'airspace',
        filter: AIRSPACE_POLYGON_FILTER,
        paint: {
            'fill-color': AIRSPACE_FILL_COLORS,
            'fill-antialias': true
        }
    }, beforeId);

    map.addLayer({
        id: 'airspace-line',
        type: 'line',
        source: 'airspace',
        filter: AIRSPACE_POLYGON_FILTER,
        paint: {
            'line-color': AIRSPACE_LINE_COLORS,
            'line-width': 3
        }
    }, beforeId);

    map.addLayer({
        id: 'airspace-airport',
        type: 'circle',
        source: 'airspace',
        filter: ['==', ['get', 'airspaceType'], 'AIRPORT'],
        paint: {
            'circle-radius': [
                'interpolate', ['linear'], ['zoom'],
                8, 8,
                12, 14
            ],
            'circle-color': 'rgba(0, 0, 0, 0)',
            'circle-stroke-color': 'rgba(30, 100, 255, 0.95)',
            'circle-stroke-width': 3
        }
    }, beforeId);

    if (map.hasImage('runway-line')) {
        map.addLayer({
            id: 'airspace-runway',
            type: 'symbol',
            source: 'airspace',
            filter: AIRPORT_RUNWAY_FILTER,
            layout: {
                'icon-image': 'runway-line',
                'icon-size': [
                    'interpolate', ['linear'], ['zoom'],
                    8, 0.44,
                    12, 0.78
                ],
                'icon-rotate': ['+', ['get', 'runwayBearing'], 90],
                'icon-rotation-alignment': 'map',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true
            }
        }, beforeId);
    }
};

var addAirspaceToMap = function(geojson){
    removeAirspaceFromMap();
    var beforeId = getLayerBeforeThermals();

    map.addSource('airspace', {
        type: 'geojson',
        data: geojson
    });

    ensureRunwayIcon(function(){
        addAirspaceLayers(beforeId);
    });
};

var fetchAirspace = function(){
    $.ajax({
        type: 'GET',
        url: 'airspace',
        success: function(data){
            lastAirspaceData = data;
            if (isAirspaceVisible) {
                addAirspaceToMap(data);
            }
        }
    });
};

var toggleAirspaceView = function(){
    var toggle = document.getElementById('airspace-toggle');
    isAirspaceVisible = toggle.checked;
    if (isAirspaceVisible) {
        if (lastAirspaceData) {
            addAirspaceToMap(lastAirspaceData);
        } else {
            fetchAirspace();
        }
    } else {
        removeAirspaceFromMap();
    }
};

var showAirspacePopup = function(e){
    var props = e.features[0].properties;
    var html;
    if (props.airspaceType === 'AIRPORT') {
        html = '<strong>' + props.LOCATION + '</strong><br>' + props.POSITIONINDICATOR;
    } else {
        var lower = props.LOWER || '-';
        var upper = props.UPPER || '-';
        html = '<strong>' + props.LOCATION + '</strong><br>' +
            props.airspaceType + '<br>' +
            'Lower: ' + lower + '<br>' +
            'Upper: ' + upper;
    }
    new maplibregl.Popup()
        .setLngLat(e.lngLat)
        .setHTML(html)
        .addTo(map);
};

var bindAirspaceLayerEvents = function(layerId){
    map.on('click', layerId, showAirspacePopup);
    map.on('mouseenter', layerId, function(){
        map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', layerId, function(){
        map.getCanvas().style.cursor = '';
    });
};

var bindAirspacePopup = function(){
    if (map._airspacePopupBound) {
        return;
    }
    map._airspacePopupBound = true;
    bindAirspaceLayerEvents('airspace-fill');
    bindAirspaceLayerEvents('airspace-airport');
    bindAirspaceLayerEvents('airspace-runway');
};

var addPointsToMap = function(jsonThermals){
      lastThermalData = jsonThermals;
      moves_since_last_fetch = 0;
      if (map.getSource("thermals")) {
        map.removeLayer("cluster-1");
        map.removeLayer("cluster-2");
        map.removeLayer("c-thermals");
        map.removeSource("thermals");
      }

      map.addSource("thermals", {
          type: "geojson",
          data: jsonThermals,
          cluster: true,
          clusterMaxZoom: 13, // Max zoom to cluster points on
          clusterRadius: 5 // Use small cluster radius for the heatmap look
      });

      map.addLayer({
          "id": "cluster-1",
          "type": "circle",
          "source": "thermals",

          "paint": {
              "circle-color": 'rgba(229,36,62, 0.1)',
              "circle-radius": {
                property: "velocity",
                type: "exponential",
                stops: velStop
              },
              "circle-blur": 1.5 // blur the circles to get a heatmap look
          },
          "filter": ["<","velocity", 1.2]
          //"filter": ["all",["==", "cluster", true],]
      });

      map.addLayer({
        // Blåsor med medelhastighet större än 1
          "id": "cluster-2",
          "type": "circle",
          "source": "thermals",

          "paint": {
              "circle-color": 'rgba(229,36,62, 0.21)',
              "circle-radius": {
                property: "velocity",
                type: "exponential",
                stops: velStop
              },
              "circle-blur": 1 // blur the circles to get a heatmap look
          },
          "filter": [">","velocity", 1.2]
      });

      map.addLayer({
        id: "c-thermals",
        type: "circle",
        source: "thermals",
        filter: ["has", "point_count"],
        paint: {
            "circle-blur": 7,
            "circle-color": {
                property: "point_count",
                type: "exponential",
                stops: [
                  [0, "rgba(229,36,62, 0.0)"],
                  [5, "rgba(229,36,62, 0.3)"],
                  [10, "rgba(229,36,62,0.4)"],
                  [20, "rgba(229,36,62,0.5)"],
                  [30, "rgba(229,27,49,0.6)"],
                  [40, "rgba(229,27,49,0.6)"],
                  [50, "rgba(229,27,49,0.6)"]
                ]
            },
            "circle-radius": {
                property: "point_count",
                type: "exponential",
                stops: [
                  [0, 0],
                 [5, 70],
                 [10, 80],
                 [20, 90],
                 [30, 100],
                 [40, 100],
                 [50, 100]
                ]
            }
        }
    });


}

map.on('load', function(){
    getLocalThermals();
    if (isAirspaceVisible) {
        fetchAirspace();
    }
    bindAirspacePopup();
});
map.on('style.load', function(){
    if (isAirspaceVisible && lastAirspaceData) {
        addAirspaceToMap(lastAirspaceData);
    }
    if (lastThermalData) {
        addPointsToMap(lastThermalData);
    }
    bindAirspacePopup();
});
map.dragRotate.disable(); //Disables rotation
getGlobalThermalCount();
