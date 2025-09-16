import React, { useState, useEffect } from 'react';
import { Play, Square, Wifi, WifiOff, Users, Clock, DollarSign, Power, PowerOff, Bell, CheckCircle, XCircle, Phone, User } from 'lucide-react';
import io from 'socket.io-client';

const AdminApp = () => {
  const [socket, setSocket] = useState(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [sessionActive, setSessionActive] = useState(false);
  const [currentSession, setCurrentSession] = useState(null);
  const [tables, setTables] = useState([]);
  const [requests, setRequests] = useState([]);
  const [sessionStats, setSessionStats] = useState({
    totalFrames: 0,
    totalRevenue: 0,
    activeFrames: 0
  });

  // Offline operations queue
  const [offlineQueue, setOfflineQueue] = useState([]);

  // Configuration
  const API_BASE = 'http://localhost:3001';
  const TOTAL_TABLES = 8;
  const FRAME_RATE = 100; // per hour

  // Initialize socket connection and setup
  useEffect(() => {
    const initializeSocket = () => {
      const newSocket = io(API_BASE);
      setSocket(newSocket);

      newSocket.on('connect', () => {
        console.log('Connected to server');
        newSocket.emit('admin-connect');
        
        // Process offline queue when reconnected
        if (offlineQueue.length > 0) {
          processOfflineQueue();
        }
      });

      newSocket.on('disconnect', () => {
        console.log('Disconnected from server');
      });

      newSocket.on('session-status', (status) => {
        setSessionActive(status.active);
        setCurrentSession(status.session);
      });

      newSocket.on('session-started', (session) => {
        setSessionActive(true);
        setCurrentSession(session);
        fetchTables();
        fetchRequests();
      });

      newSocket.on('session-ended', () => {
        setSessionActive(false);
        setCurrentSession(null);
        setTables([]);
        setRequests([]);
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

      newSocket.on('new-request', (request) => {
        setRequests(prev => [request, ...prev]);
        // Show notification
        if (Notification.permission === 'granted') {
          new Notification('New Table Request', {
            body: `${request.customer_name} requested Table ${request.table_number}`,
            icon: '/favicon.ico'
          });
        }
      });

      newSocket.on('request-updated', (update) => {
        setRequests(prev => prev.map(req => 
          req.id === update.requestId 
            ? { ...req, status: update.status }
            : req
        ));
      });

      return newSocket;
    };

    if (isOnline) {
      const newSocket = initializeSocket();
      return () => {
        newSocket.emit('admin-disconnect');
        newSocket.disconnect();
      };
    }
  }, [isOnline]);

  // Monitor online status
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Request notification permission
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // Initialize tables when session starts
  useEffect(() => {
    if (sessionActive && isOnline) {
      fetchTables();
      fetchRequests();
    } else if (!sessionActive) {
      // Initialize offline tables
      const offlineTables = Array.from({ length: TOTAL_TABLES }, (_, i) => ({
        id: i + 1,
        table_number: i + 1,
        status: 'free',
        current_frame_id: null,
        start_time: null
      }));
      setTables(offlineTables);
    }
  }, [sessionActive, isOnline]);

  const fetchTables = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/tables`);
      if (response.ok) {
        const tablesData = await response.json();
        setTables(tablesData);
        updateSessionStats(tablesData);
      }
    } catch (error) {
      console.error('Error fetching tables:', error);
    }
  };

  const fetchRequests = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/requests`);
      if (response.ok) {
        const requestsData = await response.json();
        setRequests(requestsData.filter(req => req.status === 'pending'));
      }
    } catch (error) {
      console.error('Error fetching requests:', error);
    }
  };

  const updateSessionStats = (tablesData) => {
    const activeFrames = tablesData.filter(t => t.status === 'occupied').length;
    setSessionStats(prev => ({
      ...prev,
      activeFrames
    }));
  };

  const processOfflineQueue = async () => {
    if (offlineQueue.length === 0) return;

    try {
      const response = await fetch(`${API_BASE}/api/sync/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operations: offlineQueue })
      });

      if (response.ok) {
        const result = await response.json();
        console.log('Offline queue processed:', result);
        setOfflineQueue([]);
        // Refresh data after sync
        fetchTables();
      }
    } catch (error) {
      console.error('Error processing offline queue:', error);
    }
  };

  const addToOfflineQueue = (operation) => {
    setOfflineQueue(prev => [...prev, {
      type: operation.type,
      data: operation.data,
      timestamp: new Date().toISOString()
    }]);
  };

  const startSession = async () => {
    if (!isOnline) {
      // Start offline session
      setSessionActive(true);
      setCurrentSession({
        id: Date.now(),
        date: new Date().toISOString().split('T')[0],
        active: true,
        started_at: new Date().toISOString(),
        offline: true
      });
      return;
    }

    try {
      const response = await fetch(`${API_BASE}/api/session/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      if (response.ok) {
        const data = await response.json();
        setSessionActive(true);
        setCurrentSession(data.session);
      } else {
        const error = await response.json();
        alert(error.error || 'Failed to start session');
      }
    } catch (error) {
      console.error('Error starting session:', error);
      alert('Error starting session');
    }
  };

  const endSession = async () => {
    if (!confirm('Are you sure you want to end the session? This will make the club offline for customers and owners.')) {
      return;
    }

    if (!isOnline && currentSession?.offline) {
      // End offline session
      setSessionActive(false);
      setCurrentSession(null);
      setTables([]);
      setRequests([]);
      return;
    }

    try {
      const response = await fetch(`${API_BASE}/api/session/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      if (response.ok) {
        setSessionActive(false);
        setCurrentSession(null);
        setTables([]);
        setRequests([]);
        setSessionStats({ totalFrames: 0, totalRevenue: 0, activeFrames: 0 });
      } else {
        const error = await response.json();
        alert(error.error || 'Failed to end session');
      }
    } catch (error) {
      console.error('Error ending session:', error);
      alert('Error ending session');
    }
  };

  const startFrame = async (tableNumber) => {
    const startTime = new Date().toISOString();
    
    if (!isOnline) {
      // Handle offline frame start
      const frameId = Date.now();
      setTables(prev => prev.map(table => 
        table.table_number === tableNumber 
          ? { 
              ...table, 
              status: 'occupied', 
              current_frame_id: frameId,
              start_time: startTime
            }
          : table
      ));

      // Add to offline queue
      addToOfflineQueue({
        type: 'start_frame',
        data: { tableNumber, startTime, frameId }
      });

      return;
    }

    try {
      const response = await fetch(`${API_BASE}/api/tables/${tableNumber}/start-frame`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      if (!response.ok) {
        const error = await response.json();
        alert(error.error || 'Failed to start frame');
      }
    } catch (error) {
      console.error('Error starting frame:', error);
      alert('Error starting frame');
    }
  };

  const endFrame = async (tableNumber) => {
    const table = tables.find(t => t.table_number === tableNumber);
    if (!table || !table.current_frame_id) {
      alert('No active frame found for this table');
      return;
    }

    if (!isOnline) {
      // Handle offline frame end
      if (table && table.start_time) {
        const endTime = new Date().toISOString();
        const duration = Math.ceil((new Date(endTime) - new Date(table.start_time)) / (1000 * 60));
        const amount = (duration / 60) * FRAME_RATE;
        
        setTables(prev => prev.map(t => 
          t.table_number === tableNumber 
            ? { ...t, status: 'free', current_frame_id: null, start_time: null }
            : t
        ));

        // Add to offline queue
        addToOfflineQueue({
          type: 'end_frame',
          data: { 
            frameId: table.current_frame_id, 
            endTime, 
            duration, 
            amount: amount.toFixed(2) 
          }
        });
        
        alert(`Frame ended. Duration: ${duration} minutes. Amount: $${amount.toFixed(2)}`);
      }
      return;
    }

    try {
      const response = await fetch(`${API_BASE}/api/tables/${tableNumber}/end-frame`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      if (response.ok) {
        const data = await response.json();
        alert(`Frame ended. Duration: ${data.duration} minutes. Amount: $${data.amount}`);
      } else {
        const error = await response.json();
        alert(error.error || 'Failed to end frame');
      }
    } catch (error) {
      console.error('Error ending frame:', error);
      alert('Error ending frame');
    }
  };

  const handleRequest = async (requestId, action) => {
    const status = action === 'accept' ? 'accepted' : 'rejected';

    try {
      const response = await fetch(`${API_BASE}/api/requests/${requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });

      if (response.ok) {
        setRequests(prev => prev.filter(req => req.id !== requestId));
      } else {
        const error = await response.json();
        alert(error.error || 'Failed to update request');
      }
    } catch (error) {
      console.error('Error handling request:', error);
      alert('Error processing request');
    }
  };

  const getFrameDuration = (startTime) => {
    if (!startTime) return null;
    const duration = Math.floor((new Date() - new Date(startTime)) / (1000 * 60));
    return duration;
  };

  const TableCard = ({ table }) => {
    const isOccupied = table.status === 'occupied';
    const duration = getFrameDuration(table.start_time);
    const isWarning = duration && duration >= 20;

    return (
      <div className={`p-4 rounded-lg border-2 transition-all ${
        isOccupied 
          ? isWarning 
            ? 'bg-red-100 border-red-400 animate-pulse' 
            : 'bg-yellow-100 border-yellow-400'
          : 'bg-green-100 border-green-400'
      }`}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">Table {table.table_number}</h3>
          <div className={`px-2 py-1 rounded text-sm font-medium ${
            isOccupied ? 'bg-red-200 text-red-800' : 'bg-green-200 text-green-800'
          }`}>
            {isOccupied ? 'Occupied' : 'Free'}
          </div>
        </div>

        {isOccupied && duration !== null && (
          <div className="mb-3">
            <div className="flex items-center text-sm text-gray-600 mb-1">
              <Clock className="w-4 h-4 mr-1" />
              <span>{duration} minutes</span>
            </div>
            <div className="text-sm text-gray-600">
              <DollarSign className="w-4 h-4 inline mr-1" />
              ${((duration / 60) * FRAME_RATE).toFixed(2)}
            </div>
            {isWarning && (
              <div className="text-red-600 text-sm font-medium mt-1">
                ⚠️ 20+ minutes warning!
              </div>
            )}
          </div>
        )}

        <button
          onClick={() => isOccupied ? endFrame(table.table_number) : startFrame(table.table_number)}
          disabled={!sessionActive}
          className={`w-full py-2 px-4 rounded font-medium transition-colors ${
            isOccupied
              ? 'bg-red-600 hover:bg-red-700 text-white'
              : 'bg-green-600 hover:bg-green-700 text-white'
          } ${!sessionActive ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          {isOccupied ? (
            <>
              <Square className="w-4 h-4 inline mr-2" />
              End Frame
            </>
          ) : (
            <>
              <Play className="w-4 h-4 inline mr-2" />
              Start Frame
            </>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-100 p-4">
      {/* Header */}
      <div className="bg-white rounded-lg shadow-md p-6 mb-6">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-gray-800">Snooker Club Admin</h1>
            <div className="flex items-center space-x-4 mt-2">
              <div className={`flex items-center ${isOnline ? 'text-green-600' : 'text-red-600'}`}>
                {isOnline ? <Wifi className="w-5 h-5 mr-1" /> : <WifiOff className="w-5 h-5 mr-1" />}
                <span className="font-medium">{isOnline ? 'Online' : 'Offline'}</span>
              </div>
              {currentSession && (
                <div className="text-sm text-gray-600">
                  Session: {new Date(currentSession.started_at).toLocaleDateString()}
                </div>
              )}
              {offlineQueue.length > 0 && (
                <div className="text-sm text-orange-600 font-medium">
                  {offlineQueue.length} operations queued for sync
                </div>
              )}
            </div>
          </div>

          <div className="text-right">
            {sessionActive ? (
              <button
                onClick={endSession}
                className="bg-red-600 hover:bg-red-700 text-white px-6 py-2 rounded-lg font-medium transition-colors flex items-center"
              >
                <PowerOff className="w-5 h-5 mr-2" />
                End Session
              </button>
            ) : (
              <button
                onClick={startSession}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-medium transition-colors flex items-center"
              >
                <Power className="w-5 h-5 mr-2" />
                Start Session
              </button>
            )}
          </div>
        </div>

        {/* Session Stats */}
        {sessionActive && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
            <div className="bg-blue-50 p-4 rounded-lg">
              <div className="flex items-center">
                <Users className="w-6 h-6 text-blue-600 mr-2" />
                <div>
                  <div className="text-sm text-gray-600">Active Tables</div>
                  <div className="text-2xl font-bold text-blue-600">
                    {tables.filter(t => t.status === 'occupied').length}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-green-50 p-4 rounded-lg">
              <div className="flex items-center">
                <Clock className="w-6 h-6 text-green-600 mr-2" />
                <div>
                  <div className="text-sm text-gray-600">Total Frames</div>
                  <div className="text-2xl font-bold text-green-600">{sessionStats.totalFrames}</div>
                </div>
              </div>
            </div>

            <div className="bg-yellow-50 p-4 rounded-lg">
              <div className="flex items-center">
                <DollarSign className="w-6 h-6 text-yellow-600 mr-2" />
                <div>
                  <div className="text-sm text-gray-600">Revenue Today</div>
                  <div className="text-2xl font-bold text-yellow-600">${sessionStats.totalRevenue}</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Session Status Alert */}
      {!sessionActive && (
        <div className="bg-yellow-100 border-l-4 border-yellow-500 p-4 mb-6 rounded">
          <div className="flex">
            <div className="ml-3">
              <p className="text-sm text-yellow-700">
                <strong>Session not active.</strong> Start a session to begin club operations and enable customer/owner applications.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Offline Mode Alert */}
      {!isOnline && sessionActive && (
        <div className="bg-orange-100 border-l-4 border-orange-500 p-4 mb-6 rounded">
          <div className="flex">
            <div className="ml-3">
              <p className="text-sm text-orange-700">
                <strong>Offline Mode.</strong> You can continue managing tables locally. Data will sync when connection is restored.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Tables Grid */}
      {sessionActive && (
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-xl font-bold text-gray-800 mb-6">Table Management</h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {tables.map((table) => (
              <TableCard key={table.table_number} table={table} />
            ))}
          </div>

          {/* Legend */}
          <div className="flex justify-center space-x-6 mt-6 text-sm">
            <div className="flex items-center">
              <div className="w-4 h-4 bg-green-400 rounded mr-2"></div>
              <span>Free</span>
            </div>
            <div className="flex items-center">
              <div className="w-4 h-4 bg-yellow-400 rounded mr-2"></div>
              <span>Occupied</span>
            </div>
            <div className="flex items-center">
              <div className="w-4 h-4 bg-red-400 rounded mr-2 animate-pulse"></div>
              <span>20+ Minutes Warning</span>
            </div>
          </div>
        </div>
      )}

      {/* Customer Requests Section */}
      {sessionActive && isOnline && requests.length > 0 && (
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-gray-800">Customer Requests</h2>
            <div className="flex items-center text-red-600">
              <Bell className="w-5 h-5 mr-1" />
              <span className="font-medium">{requests.length}</span>
            </div>
          </div>
          
          <div className="space-y-3">
            {requests.map((request) => (
              <div key={request.id} className="flex items-center justify-between p-4 border rounded-lg bg-blue-50 border-blue-200">
                <div className="flex items-center space-x-4">
                  <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center">
                    <User className="w-6 h-6 text-blue-600" />
                  </div>
                  <div>
                    <div className="font-medium text-gray-900">{request.customer_name}</div>
                    <div className="text-sm text-gray-600 flex items-center mt-1">
                      <span className="mr-3">Table {request.table_number}</span>
                      <Phone className="w-4 h-4 mr-1" />
                      <span>{request.phone}</span>
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                      {new Date(request.created_at).toLocaleTimeString()}
                    </div>
                  </div>
                </div>
                
                <div className="flex space-x-2">
                  <button 
                    onClick={() => handleRequest(request.id, 'accept')}
                    className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg text-sm transition-colors flex items-center"
                  >
                    <CheckCircle className="w-4 h-4 mr-1" />
                    Accept
                  </button>
                  <button 
                    onClick={() => handleRequest(request.id, 'reject')}
                    className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm transition-colors flex items-center"
                  >
                    <XCircle className="w-4 h-4 mr-1" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* No Requests Message */}
      {sessionActive && isOnline && requests.length === 0 && (
        <div className="bg-white rounded-lg shadow-md p-6 mb-6 text-center">
          <h2 className="text-xl font-bold text-gray-800 mb-2">Customer Requests</h2>
          <p className="text-gray-500">No pending requests at the moment</p>
        </div>
      )}

      {/* Footer */}
      <div className="mt-8 text-center text-sm text-gray-500">
        <p>Snooker Club Management System v1.0</p>
        <p>Admin Software - Primary Controller</p>
        {currentSession?.offline && (
          <p className="text-orange-600 font-medium mt-1">Running in Offline Mode</p>
        )}
      </div>
    </div>
  );
};

export default AdminApp;