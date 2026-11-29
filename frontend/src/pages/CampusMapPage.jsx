import React, { useState } from 'react';
import { FaMapMarkerAlt, FaLayerGroup, FaRoute, FaBuilding } from 'react-icons/fa';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import '../styles2/CampusMapPage.css';
import L from 'leaflet';

// Fix Leaflet marker icons in Vite/React
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Campus buildings data with coordinates at NIT Raipur
const campusBuildings = [
  { id: 'admin', name: 'Administrative Building', coords: [21.2495, 81.6050], floors: ['Ground Floor', 'First Floor'] },
  { id: 'cse', name: 'Computer Science & Engineering Dept', coords: [21.2493, 81.6054], floors: ['Ground Floor', 'First Floor', 'Second Floor'] },
  { id: 'mech', name: 'Mechanical Engineering Dept', coords: [21.2488, 81.6048], floors: ['Ground Floor', 'First Floor'] },
  { id: 'library', name: 'Central Library', coords: [21.2498, 81.6060], floors: ['Ground Floor', 'First Floor', 'Reading Hall'] },
  { id: 'audi', name: 'Institute Auditorium', coords: [21.2502, 81.6052], floors: ['Main Hall', 'Balcony'] }
];

export default function CampusMapPage() {
  const [selectedBuilding, setSelectedBuilding] = useState(campusBuildings[1]);
  const [selectedFloor, setSelectedFloor] = useState(selectedBuilding.floors[0]);
  const [startPoint, setStartPoint] = useState('');
  const [endPoint, setEndPoint] = useState('');
  const [routeInfo, setRouteInfo] = useState(null);

  const handleBuildingChange = (building) => {
    setSelectedBuilding(building);
    setSelectedFloor(building.floors[0]);
    setRouteInfo(null);
  };

  const handleNavigate = (e) => {
    e.preventDefault();
    if (!startPoint || !endPoint) {
      alert("Please select both a starting point and a destination.");
      return;
    }
    setRouteInfo({
      from: startPoint,
      to: endPoint,
      distance: "approx. 120 meters",
      time: "2 mins walk",
      steps: [
        `Start at ${startPoint}`,
        `Proceed along the main corridor of ${selectedBuilding.name}`,
        `Take the stairs/elevator to ${selectedFloor}`,
        `Arrive at destination: ${endPoint}`
      ]
    });
  };

  return (
    <div className="campus-page">
      <div className="campus-shell">

        {/* Header Section */}
        <header className="campus-hero">
          <span className="campus-hero-eyebrow">Campus View</span>
          <h1 className="campus-hero-title">
            NIT Raipur <span>Interactive Campus Map</span>
          </h1>
          <p className="campus-hero-subtitle">
            Explore college buildings floor-by-floor and find precise routes across campus.
          </p>
        </header>

        {/* Main Grid Layout */}
        <div className="campus-layout">

          {/* Left Column: Building & Floor Selector */}
          <aside className="campus-sidebar">

            {/* Buildings List */}
            <div className="campus-panel">
              <h2 className="campus-panel-title">
                <FaBuilding /> Campus Buildings
              </h2>
              <div className="campus-building-list">
                {campusBuildings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleBuildingChange(b)}
                    className={`campus-building-btn ${selectedBuilding.id === b.id ? 'is-active' : ''}`}
                  >
                    <FaMapMarkerAlt className="campus-building-icon" />
                    <span>{b.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Floor Selector */}
            <div className="campus-panel">
              <h2 className="campus-panel-title">
                <FaLayerGroup /> Floor Level
              </h2>
              <div className="campus-floor-list">
                {selectedBuilding.floors.map((floor, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedFloor(floor)}
                    className={`campus-floor-btn ${selectedFloor === floor ? 'is-active' : ''}`}
                  >
                    {floor}
                  </button>
                ))}
              </div>
            </div>

            {/* Navigation / Route Finder */}
            <div className="campus-panel">
              <h2 className="campus-panel-title">
                <FaRoute /> Point-to-Point Navigation
              </h2>
              <form onSubmit={handleNavigate} className="campus-form">
                <div className="campus-field">
                  <label>Starting Point / Room</label>
                  <input
                    type="text"
                    placeholder="e.g. Main Entrance, Lab 1"
                    value={startPoint}
                    onChange={(e) => setStartPoint(e.target.value)}
                  />
                </div>
                <div className="campus-field">
                  <label>Destination Room / Dept</label>
                  <input
                    type="text"
                    placeholder="e.g. HOD Cabin, Seminar Hall"
                    value={endPoint}
                    onChange={(e) => setEndPoint(e.target.value)}
                  />
                </div>
                <button type="submit" className="campus-submit">
                  Find Route & Directions
                </button>
              </form>
            </div>

          </aside>

          {/* Right Column: Interactive Leaflet Map Viewport */}
          <section className="campus-panel campus-map-panel">

            <div className="campus-map-head">
              <div>
                <h3>{selectedBuilding.name}</h3>
                <p>Viewing: {selectedFloor}</p>
              </div>
              <span className="campus-live-badge">
                Live Leaflet Map
              </span>
            </div>

            {/* Map Container with explicit height */}
            <div className="campus-map-frame">
              <MapContainer 
                center={selectedBuilding.coords} 
                zoom={18} 
                scrollWheelZoom={false} 
                style={{ height: '100%', width: '100%' }}
                key={selectedBuilding.id}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {campusBuildings.map((b) => (
                  <Marker 
                    key={b.id} 
                    position={b.coords}
                    eventHandlers={{
                      click: () => handleBuildingChange(b),
                    }}
                  >
                    <Popup>
                      <strong>{b.name}</strong> <br /> Selected Floor: {selectedFloor}
                    </Popup>
                  </Marker>
                ))}
              </MapContainer>
            </div>

            {routeInfo && (
              <div className="campus-route">
                <div className="campus-route-head">
                  <span>ROUTE FOUND</span>
                  <span>{routeInfo.distance} • {routeInfo.time}</span>
                </div>
                <ul>
                  {routeInfo.steps.map((step, sIdx) => (
                    <li key={sIdx}>{step}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="campus-map-footnote">
              NIT Raipur Campus Navigation System • Powered by Leaflet & OpenStreetMap
            </div>

          </section>

        </div>

      </div>
    </div>
  );
}
