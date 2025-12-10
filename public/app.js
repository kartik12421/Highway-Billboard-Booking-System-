document.addEventListener('DOMContentLoaded', () => {
    const boardsList = document.getElementById('boards-list');
    const addBoardForm = document.getElementById('add-board-form');
    const messageDiv = document.getElementById('message');
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('register-form');
    const logoutButton = document.getElementById('logout-button');

    // Function to handle unauthorized responses
    const handleUnauthorized = (response) => {
        if (response.status === 401) {
            window.location.href = 'login.html';
            return true;
        }
        return false;
    };

    // Function to fetch and display boards
    const fetchBoards = async () => {
        try {
            const [boardsResponse, currentUserResponse] = await Promise.all([
                fetch('/api/boards'),
                fetch('/api/current-user')
            ]);

            if (handleUnauthorized(boardsResponse)) return;
            const boards = await boardsResponse.json();

            const currentUserData = await currentUserResponse.json();
            let currentUserId = currentUserData.user ? currentUserData.user.id : null; // Ensure currentUserId is set

            if (boardsList) {
                boardsList.innerHTML = ''; // Clear existing boards
                const filteredBoards = boards.filter(board => {
                    // Display if available, or if booked by someone else
                    return board.is_available || (board.booking_user_id !== currentUserId);
                });

                if (filteredBoards.length === 0) {
                    boardsList.innerHTML = '<p>No available boards at the moment.</p>';
                    return;
                }

                filteredBoards.forEach(board => {
                    const boardCard = document.createElement('div');
                    boardCard.classList.add('board-card');
                    boardCard.innerHTML = `
                        <h3>${board.location}</h3>
                        <p>Size: ${board.size}</p>
                        <p>Price: ₹${board.price}</p>
                        <p>Status: <span class="status ${board.is_available ? 'available' : 'booked'}">${board.is_available ? 'Available' : 'Booked'}</span></p>
                        ${board.is_available ? `<input type="checkbox" class="board-checkbox" data-id="${board.id}"> Select for Bulk Booking` : ''}
                        <button data-id="${board.id}" ${!board.is_available ? 'disabled' : ''}>Book Now</button>
                    `;
                    boardsList.appendChild(boardCard);
                });

                const selectedBoardIds = new Set();
                const bookSelectedButton = document.getElementById('book-selected-button');

                const updateBulkBookButtonVisibility = () => {
                    if (bookSelectedButton) {
                        bookSelectedButton.style.display = selectedBoardIds.size > 0 ? 'block' : 'none';
                    }
                };

                document.querySelectorAll('.board-checkbox').forEach(checkbox => {
                    checkbox.addEventListener('change', (event) => {
                        const boardId = event.target.dataset.id;
                        if (event.target.checked) {
                            selectedBoardIds.add(boardId);
                        } else {
                            selectedBoardIds.delete(boardId);
                        }
                        updateBulkBookButtonVisibility();
                    });
                });

                // Add event listeners to Book Now buttons
                document.querySelectorAll('.board-card button').forEach(button => {
                    button.addEventListener('click', async (event) => {
                        const boardId = event.target.dataset.id;
                        try {
                            const response = await fetch(`/api/boards/${boardId}/book`, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json'
                                }
                            });
                            if (handleUnauthorized(response)) return;
                            const result = await response.json();
                            if (response.ok) {
                                alert(result.message);
                                fetchBoards(); // Refresh the list
                                fetchUserBoards(); // Refresh user dashboard
                            } else {
                                alert(result.error || 'Failed to book board');
                            }
                        } catch (error) {
                            console.error('Error booking board:', error);
                            alert('An error occurred while booking the board.');
                        }
                    });
                });

                // Handle Bulk Booking Form Submission
                const bulkBookForm = document.getElementById('bulk-book-form');
                if (bulkBookForm) {
                    bulkBookForm.addEventListener('submit', async (event) => {
                        event.preventDefault();
                        if (selectedBoardIds.size === 0) {
                            alert('Please select at least one board to book.');
                            return;
                        }

                        try {
                            const response = await fetch('/api/boards/bulk-book', {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json'
                                },
                                body: JSON.stringify({ boardIds: Array.from(selectedBoardIds) })
                            });
                            if (handleUnauthorized(response)) return;
                            const result = await response.json();
                            if (response.ok) {
                                alert(result.message);
                                selectedBoardIds.clear(); // Clear selection
                                updateBulkBookButtonVisibility();
                                fetchBoards(); // Refresh the list
                                fetchUserBoards(); // Refresh user dashboard
                            } else {
                                alert(result.error || 'Failed to bulk book boards');
                            }
                        } catch (error) {
                            console.error('Error bulk booking boards:', error);
                            alert('An error occurred while bulk booking the boards.');
                        }
                    });
                }
            }
        } catch (error) {
            console.error('Error fetching boards:', error);
            if (boardsList) {
                boardsList.innerHTML = '<p>Failed to load boards. Please ensure the backend server is running and connected to the database.</p>';
            }
        }
    };

    // Handle Add New Board form submission
    if (addBoardForm) {
        addBoardForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const formData = new FormData(addBoardForm);
            const boardData = Object.fromEntries(formData.entries());

            try {
                const response = await fetch('/api/boards', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(boardData)
                });
                if (handleUnauthorized(response)) return;
                const result = await response.json();
                if (response.ok) {
                    if (messageDiv) {
                        messageDiv.textContent = result.message;
                        messageDiv.style.color = 'green';
                    }
                    addBoardForm.reset();
                } else {
                    if (messageDiv) {
                        messageDiv.textContent = result.error || 'Failed to add board';
                        messageDiv.style.color = 'red';
                    }
                }
            } catch (error) {
                console.error('Error adding board:', error);
                if (messageDiv) {
                    messageDiv.textContent = 'An error occurred while adding the board.';
                    messageDiv.style.color = 'red';
                }
            }
        });
    }

    // Load boards if on the index page
    if (boardsList) {
        fetchBoards();
    }

    // Function to fetch and display user's booked boards (for dashboard.html)
    const fetchUserBoards = async () => {
        const userBoardsList = document.getElementById('user-boards-list');
        if (!userBoardsList) return; // Only run if on the dashboard page

        try {
            const response = await fetch('/api/user/boards');
            if (handleUnauthorized(response)) return;
            const boards = await response.json();

            userBoardsList.innerHTML = ''; // Clear existing content
            if (boards.length === 0) {
                userBoardsList.innerHTML = '<p>You have not booked any boards yet.</p>';
                return;
            }

            boards.forEach(board => {
                const boardCard = document.createElement('div');
                boardCard.classList.add('board-card');
                boardCard.innerHTML = `
                    <h3>${board.location}</h3>
                    <p>Size: ${board.size}</p>
                    <p>Price: ₹${board.price}</p>
                    <p>Status: <span class="status ${board.is_available ? 'available' : 'booked'}">${board.is_available ? 'Available' : 'Booked'}</span></p>
                    <p>Booked On: ${new Date(board.booking_date).toLocaleString()}</p>
                `;
                userBoardsList.appendChild(boardCard);
            });

        } catch (error) {
            console.error('Error fetching user boards:', error);
            userBoardsList.innerHTML = '<p>Failed to load your booked boards.</p>';
        }
    };

    // Load user boards if on the dashboard page
    if (document.getElementById('user-boards-list')) {
        fetchUserBoards();
    }

    // Handle Register form submission
    if (registerForm) {
        registerForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const formData = new FormData(registerForm);
            const userData = Object.fromEntries(formData.entries());

            try {
                const response = await fetch('/api/register', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(userData)
                });
                const result = await response.json();
                if (response.ok) {
                    if (messageDiv) {
                        messageDiv.textContent = result.message;
                        messageDiv.style.color = 'green';
                    }
                    registerForm.reset();
                    alert('Registration successful! You can now log in.');
                    window.location.href = 'login.html'; // Redirect to login
                } else {
                    if (messageDiv) {
                        messageDiv.textContent = result.error || 'Registration failed';
                        messageDiv.style.color = 'red';
                    }
                }
            } catch (error) {
                console.error('Error during registration:', error);
                if (messageDiv) {
                    messageDiv.textContent = 'An error occurred during registration.';
                    messageDiv.style.color = 'red';
                }
            }
        });
    }

    // Handle Login form submission
    if (loginForm) {
        console.log('Login form element found.');
        loginForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            console.log('Login form submitted.');
            const formData = new FormData(loginForm);
            const userData = Object.fromEntries(formData.entries());
            console.log('User data for login:', userData);

            try {
                const response = await fetch('/api/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(userData)
                });
                console.log('Login API response received:', response);
                const result = await response.json();
                console.log('Login API result:', result);
                if (response.ok) {
                    alert('Login successful!');
                    window.location.href = 'index.html'; // Redirect to home page
                } else {
                    if (messageDiv) {
                        messageDiv.textContent = result.error || 'Login failed';
                        messageDiv.style.color = 'red';
                    }
                }
            } catch (error) {
                console.error('Error during login:', error);
                if (messageDiv) {
                    messageDiv.textContent = 'An error occurred during login.';
                    messageDiv.style.color = 'red';
                }
            }
        });
    }

    // Handle Logout button click
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                const response = await fetch('/api/logout', {
                    method: 'POST'
                });
                const result = await response.json();
                if (response.ok) {
                    alert('Logged out successfully!');
                    window.location.href = 'login.html'; // Redirect to login page
                } else {
                    alert(result.error || 'Failed to log out');
                }
            } catch (error) {
                console.error('Error during logout:', error);
                alert('An error occurred during logout.');
            }
        });
    }
});