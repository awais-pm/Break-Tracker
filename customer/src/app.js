import React, { useState, useEffect } from 'react';
import { Clock, Users, Phone, User, AlertCircle, Wifi, WifiOff } from 'lucide-react';
import io from 'socket.io-client';

const CustomerApp = () => {
  const [socket, setSocket] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [adminOnline, setAdminOnline] = useState(false);
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState(null);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [customerInfo, setCustomerInfo] = useState({ name: '', phone: '' });
  const [myRequests, setMyRequests] = useState([]);

  const API_BASE = 'http://localhost:3001';

  // Initialize socket connection
  useEffect(() => {
    const newSocket = io(API_BASE);
    setSocket(newSocket);

    newSocket.on('connect', () => {
      setIsConnected(true);
      console.log('Connected to server');
    });

    newSocket.on('disconnect', () => {
      setIsConnected(false);
      console.log('Disconnected from server');
    });

    newSocket.on('session-status', (status) => {
      setSessionActive(status.active);
      setAdminOnline(status.adminOnline);
      
      if (status.active && status.adminOnline) {
        fetchTables();
      }
    });

    newSocket.on('session-started', () => {
      setSessionActive(true);
      setAdminOnline(true);
      fetchTables();
    });

    newSocket.on('session-ended', () => {
      setSessionActive(false);
      setAdminOnline(false);
      setTables([]);
    });

    newSocket.on('admin-status', (status) => {
      setAdminOnline(status.online);
      if (!status.online) {
        setTables([]);
      } else if (sessionActive) {
        fetchTables();
      }
    });

    newSocket.on('table-updated', (tableUpdate) => {
      setTables(prev => prev.map(table => 
        table.table_number === tableUpdate.tableNumber 
          ? { 
              ...table, 
              status: tableUpdate.status, 
              current_frame_id: tableUpdate.frameId,
              start_time: tableUpdate.startTime || table.start_time
            }
          : table
      ));
    });

    return () => {
      newSocket.disconnect();
    };
  }, []);

  const fetchTables = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/tables`);
      if (response.ok) {
        const tablesData = await response.json();
        setTables(tablesData);
      }
    } catch (error) {
      console.error('Error fetching tables:', error);
    }
  };

  const submitRequest = async () => {
    if (!customerInfo.name.trim() || !customerInfo.phone.trim()) {
      alert('Please fill in all fields');
      return;
    }

    try {
      const response = await fetch(`${API_BASE}/api/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableNumber: selectedTable,
          customerName: customerInfo.name,
          phone: customerInfo.phone
        })
      });

      if (response.ok) {
        const request = await response.json();
        setMyRequests(prev => [...prev, request]);
        setShowRequestForm(false);
        setSelectedTable(null);
        setCustomerInfo({ name: '', phone: '' });
        alert('Request submitted successfully!');
      } else {
        const error = await response.json();
        alert(error.error || 'Failed to submit request');
      }
    } catch (error) {
      console.error('Error submitting request:', error);
      alert('Error submitting request');
    }
  };

  const getFrameDuration = (startTime) => {
    if (!startTime) return 0;
    return Math.floor((new Date() - new Date(startTime)) / (1000 * 60));
  };

  const getEstimatedWaitTime = (table) => {
    if (table.status === 'free') return 0;
    const duration = getFrameDuration(table.start_time);
    // Estimate based on average frame time (45 minutes) minus current duration
    return Math.max(0, 45 - duration);
  };

  // Render offline/inactive states
  if (!isConnected) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-lg p-8 text-center max-w-md w-full">
          <WifiOff className="w-16 h-16 text-red-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-800 mb-2">Connection Lost</h2>
          <p className="text-gray-600 mb-4">
            Unable to connect to the club server. Please check your internet connection.
          </p>
          <div className="animate-pulse">
            <div className="text-sm text-gray-500">Attempting to reconnect...</div>
          </div>
        </div>
      </div>
    );
  }

  if (!sessionActive || !adminOnline) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-lg p-8 text-center max-w-md w-full">
          <AlertCircle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-800 mb-2">Club Offline</h2>
          <p className="text-gray-600 mb-4">
            {!sessionActive 
              ? "The club session is not active. Please wait for the club to open."
              : "The club admin is offline. Table bookings are temporarily unavailable."
            }
          </p>
          <div className="text-sm text-gray-500">
            Please check back later or contact the club directly.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-600 to-blue-800 text-white p-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Snooker Club</h1>
            <p className="text-blue-100">Table Booking System</p>
          </div>
          <div className="flex items-center">
            <Wifi className="w-5 h-5 mr-1" />
            <span className="text-sm">Online</span>
          </div>
        </div>
      </div>

      {/* Status Bar */}
      <div className="bg-white shadow-sm p-4">
        <div className="flex justify-between items-center text-sm">
          <div className="flex items-center space-x-4">
            <div className="flex items-center text-green-600">
              <div className="w-2 h-2 bg-green-500 rounded-full mr-2"></div>
              Club Online
            </div>
            <div className="text-gray-600">
              {tables.filter(t => t.status === 'free').length} of {tables.length} tables free
            </div>
          </div>
          <div className="text-gray-500">
            {new Date().toLocaleTimeString()}
          </div>
        </div>
      </div>

      {/* Tables Grid */}
      <div className="p-4">
        <h2 className="text-xl font-semibold text-gray-800 mb-4">Available Tables</h2>
        
        <div className="grid grid-cols-2 gap-4">
          {tables.map((table) => {
            const duration = getFrameDuration(table.start_time);
            const waitTime = getEstimatedWaitTime(table);
            const isOccupied = table.status === 'occupied';

            return (
              <div 
                key={table.table_number}
                className={`rounded-lg border-2 p-4 transition-all ${
                  isOccupied 
                    ? 'bg-red-50 border-red-200' 
                    : 'bg-green-50 border-green-200'
                }`}
              >
                <div className="text-center">
                  <div className="text-lg font-bold text-gray-800 mb-2">
                    Table {table.table_number}
                  </div>
                  
                  <div className={`inline-block px-3 py-1 rounded-full text-sm font-medium mb-3 ${
                    isOccupied 
                      ? 'bg-red-200 text-red-800'
                      : 'bg-green-200 text-green-800'
                  }`}>
                    {isOccupied ? 'Occupied' : 'Free'}
                  </div>

                  {isOccupied ? (
                    <div className="space-y-2 mb-4">
                      <div className="flex items-center justify-center text-sm text-gray-600">
                        <Clock className="w-4 h-4 mr-1" />
                        {duration} min
                      </div>
                      {waitTime > 0 && (
                        <div className="text-xs text-gray-500">
                          Est. wait: ~{waitTime} min
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mb-4">
                      <div className="text-sm text-green-700 font-medium">
                        Available Now
                      </div>
                    </div>
                  )}

                  <button
                    onClick={() => {
                      setSelectedTable(table.table_number);
                      setShowRequestForm(true);
                    }}
                    disabled={false}
                    className={`w-full py-2 px-4 rounded-lg font-medium transition-colors ${
                      isOccupied
                        ? 'bg-orange-600 hover:bg-orange-700 text-white'
                        : 'bg-green-600 hover:bg-green-700 text-white'
                    }`}
                  >
                    {isOccupied ? 'Join Queue' : 'Request Table'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className="flex justify-center space-x-6 mt-6 text-sm text-gray-600">
          <div className="flex items-center">
            <div className="w-4 h-4 bg-green-200 rounded mr-2"></div>
            <span>Available</span>
          </div>
          <div className="flex items-center">
            <div className="w-4 h-4 bg-red-200 rounded mr-2"></div>
            <span>Occupied</span>
          </div>
        </div>
      </div>

      {/* My Requests */}
      {myRequests.length > 0 && (
        <div className="p-4">
          <h3 className="text-lg font-semibold text-gray-800 mb-3">My Requests</h3>
          <div className="space-y-2">
            {myRequests.map((request) => (
              <div key={request.id} className="bg-white rounded-lg border p-3">
                <div className="flex justify-between items-center">
                  <div>
                    <div className="font-medium">Table {request.table_number}</div>
                    <div className="text-sm text-gray-600">
                      Status: <span className="capitalize">{request.status}</span>
                    </div>
                  </div>
                  <div className="text-xs text-gray-500">
                    {new Date(request.created_at).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Request Form Modal */}
      {showRequestForm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
            <div className="p-6">
              <h3 className="text-xl font-bold text-gray-800 mb-4">
                Request Table {selectedTable}
              </h3>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Your Name
                  </label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                    <input
                      type="text"
                      value={customerInfo.name}
                      onChange={(e) => setCustomerInfo(prev => ({...prev, name: e.target.value}))}
                      className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Enter your name"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Phone Number
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                    <input
                      type="tel"
                      value={customerInfo.phone}
                      onChange={(e) => setCustomerInfo(prev => ({...prev, phone: e.target.value}))}
                      className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      placeholder="Enter your phone number"
                    />
                  </div>
                </div>
              </div>

              <div className="flex space-x-3 mt-6">
                <button
                  onClick={() => {
                    setShowRequestForm(false);
                    setSelectedTable(null);
                    setCustomerInfo({ name: '', phone: '' });
                  }}
                  className="flex-1 py-2 px-4 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={submitRequest}
                  className="flex-1 py-2 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  Submit Request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="p-4 text-center text-sm text-gray-500">
        <p>Snooker Club Customer App v1.0</p>
        <p>For assistance, please contact club staff</p>
      </div>
    </div>
  );
};

export default CustomerApp;